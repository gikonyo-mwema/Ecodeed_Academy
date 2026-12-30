"""
═══════════════════════════════════════════════════════════════════════════════
COURSE API VIEWS — Course management and enrollment endpoints.

Provides REST endpoints for course browsing, creation, enrollment, and module
content retrieval. Includes permission-based access control (instructors can
manage courses, students can enroll and access content).

═══════════════════════════════════════════════════════════════════════════════
KEY ENDPOINTS
═══════════════════════════════════════════════════════════════════════════════

Courses:
  GET    /api/v1/courses/                 - List published courses (paginated)
  POST   /api/v1/courses/                 - Create course (instructors/admins)
  GET    /api/v1/courses/{id}/            - Retrieve course details + modules
  PUT    /api/v1/courses/{id}/            - Update course (instructor only)
  PATCH  /api/v1/courses/{id}/            - Partial update
  DELETE /api/v1/courses/{id}/            - Delete course (instructor only)
  GET    /api/v1/courses/{id}/content/    - Get full curriculum (enrolled users)
  GET    /api/v1/courses/{id}/enroll/     - Enroll current user

Enrollments:
  GET    /api/v1/enrollments/             - List user's enrollments
  GET    /api/v1/enrollments/{id}/        - Get enrollment details

Modules:
  GET    /api/v1/modules/{id}/            - Get module + lessons
  POST   /api/v1/modules/                 - Create module (instructor)

═══════════════════════════════════════════════════════════════════════════════
PERMISSIONS
═══════════════════════════════════════════════════════════════════════════════

Course Visibility:
  - Public (is_live=true): Visible to all users
  - Draft (is_live=false):
    * Instructor creator: Can see and edit
    * Admin: Can see and edit
    * Others: Hidden

Course Editing:
  - Instructor: Can edit/delete own courses
  - Admin: Can edit/delete any course
  - Others: Read-only access

Enrollment:
  - Authenticated users: Can enroll in published courses
  - Enrolled users: Can access course content
  - Non-enrolled: Limited content access (preview only)

═══════════════════════════════════════════════════════════════════════════════
QUERY OPTIMIZATION
═══════════════════════════════════════════════════════════════════════════════

Uses select_related and prefetch_related to prevent N+1 queries:
  - select_related('instructor'): Course creator (FK)
  - prefetch_related('modules__lessons'): Module lessons (reverse FK)
  - prefetch_related('modules__assignments'): Module assignments
  - prefetch_related('modules__live_sessions'): Module live sessions
  - prefetch_related('modules__resources'): Module resources
  - annotate(_enrollment_count=Count('enrollments')): Enrollment count

═══════════════════════════════════════════════════════════════════════════════
PAGINATION
═══════════════════════════════════════════════════════════════════════════════

List endpoints use CoursePageNumberPagination (default: 10 per page, max: 50)
Response format:
  {
    "count": 150,
    "next": "http://api.example.com/courses/?page=2",
    "previous": null,
    "results": [...]
  }

═══════════════════════════════════════════════════════════════════════════════
"""

from decimal import Decimal

from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from django.db import transaction
from django.db.models import Count, Exists, IntegerField, OuterRef, Prefetch, Q, Subquery, Sum
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from .access import (
    ACCESS_STATUSES, compute_week_unlocks, grant_enrollment, unlocked_module_ids,
)
from .models import (
    Course, Enrollment, Lesson, LessonCompletion, LiveSession, Module, Resource, Assignment,
)
from .serializers import (
    CourseSerializer, CourseListSerializer, EnrollmentSerializer, CourseContentSerializer,
    LessonDetailSerializer, LiveSessionDetailSerializer,
    ResourceDetailSerializer, AssignmentDetailSerializer,
)
from .permissions import IsInstructorOrReadOnly, IsModuleContentInstructor
from users.serializers import UserSerializer as _UserSerializer
from rest_framework import serializers as _serializers


def _count_subquery(queryset, group_field):
    """Correlated COUNT(*) that avoids the row explosion of chained JOIN + Count()."""
    return Coalesce(
        Subquery(
            queryset.order_by().values(group_field)
            .annotate(c=Count('pk')).values('c')[:1],
            output_field=IntegerField(),
        ),
        0,
    )


def annotate_course_counts(qs):
    """Enrollment / module / lesson counts for course cards in one query."""
    return qs.annotate(
        _enrollment_count=_count_subquery(
            Enrollment.objects.filter(course=OuterRef('pk')), 'course'),
        _module_count=_count_subquery(
            Module.objects.filter(course=OuterRef('pk')), 'course'),
        _lesson_count=_count_subquery(
            Lesson.objects.filter(module__course=OuterRef('pk')), 'module__course'),
    )


def _redact_locked_modules(data, unlocked_ids):
    """Strip paid material from weeks the student has not unlocked yet."""
    for module in data.get('modules', []):
        unlocked = module['id'] in unlocked_ids
        module['is_unlocked'] = unlocked
        if unlocked:
            continue
        for lesson in module.get('lessons', []):
            lesson['content'] = ''
            lesson['video_url'] = None
        for ls in module.get('live_sessions', []):
            ls['zoom_link'] = None
            ls['recording_url'] = None
        for r in module.get('resources', []):
            r['file_url'] = None
        for a in module.get('assignments', []):
            a['description'] = ''
            a['resource_url'] = None
    for section in data.get('curriculum', []):
        if section['id'] in unlocked_ids:
            continue
        for item in section.get('items', []):
            item['content'] = ''
            item['video_url'] = ''
        for ls in section.get('live_sessions', []):
            ls['zoom_link'] = ''
            ls['recording_url'] = ''
        for r in section.get('resources', []):
            r['file_url'] = ''
    return data


class _EnrollmentRosterSerializer(_serializers.ModelSerializer):
    """Minimal enrollment + user snapshot for the per-course student roster."""
    user = _UserSerializer(read_only=True)
    progress_percentage = _serializers.SerializerMethodField()

    def get_progress_percentage(self, obj):
        total = getattr(obj, 'total_lessons', 0)
        return round(obj.completed_count / total * 100, 1) if total else 0

    class Meta:
        model = Enrollment
        fields = ['id', 'user', 'status', 'enrolled_at', 'progress_percentage']


class CourseViewSet(viewsets.ModelViewSet):
    """
    CourseViewSet — REST API for course management and enrollment.
    
    Provides CRUD operations for courses with role-based access control.
    Instructors can create/edit their own courses; students can enroll
    and access content.
    
    Permissions:
      - Anonymous: GET (list published courses)
      - Authenticated: GET, POST (create), GET detail
      - Instructor: Can edit/delete own courses
      - Admin: Can edit/delete any course
    
    Serializers:
      - List/catalogue: CourseListSerializer (card data + counts, no curriculum)
      - Detail: CourseSerializer (paid links only for owner/staff)
      - Write: CourseContentSerializer (includes curriculum, sessions, resources)
    
    Methods:
      list(): List published courses with filtering
      create(): Create new course (instructor/admin only)
      retrieve(): Get course details with modules
      content(): Get full curriculum content (enrolled users only)
      weeks(): Weekly content with lock status (enrolled users only)
      stats(): Enrollment / revenue metrics (admin: all, instructor: own)
    
    @viewset CourseViewSet
    @version 1.1.0
    """
    
    serializer_class = CourseSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    CATALOGUE_ACTIONS = ('list', 'by_category')

    def get_serializer_class(self):
        """Use CourseContentSerializer for create/update to handle curriculum.
        Use CourseSerializer for partial_update (PATCH) to allow simple field updates
        like status changes without requiring full curriculum data.
        Catalogue listings use the lightweight CourseListSerializer."""
        if self.action in ('create', 'update'):
            return CourseContentSerializer
        if self.action in self.CATALOGUE_ACTIONS:
            return CourseListSerializer
        return CourseSerializer

    def get_queryset(self):
        """
        Catalogue actions (list, by-category) return card data only, so they
        skip the curriculum prefetch.  Public visitors and students see LIVE
        courses; instructors also see their own and upcoming cohorts; staff
        see everything.

        Detail actions hide DRAFT courses from everyone except staff, the
        instructor, and students already enrolled (so un-publishing a course
        never locks out people who paid for it).
        """
        user = self.request.user

        if self.action in self.CATALOGUE_ACTIONS:
            qs = annotate_course_counts(Course.objects.select_related('instructor'))
            category = self.request.query_params.get('category')
            if category:
                qs = qs.filter(category=category)
            if self.action == 'by_category':
                return qs.filter(status='LIVE')
            if user.is_authenticated and user.is_staff:
                return qs
            if user.is_authenticated and user.is_mentor:
                return qs.filter(
                    Q(status='LIVE') | Q(instructor=user) | Q(status='UPCOMING_COHORT')
                )
            return qs.filter(status='LIVE')

        qs = Course.objects.select_related('instructor').prefetch_related(
            'modules__lessons',
            'modules__assignments',
            'modules__live_sessions',
            'modules__resources',
        ).annotate(
            _enrollment_count=_count_subquery(
                Enrollment.objects.filter(course=OuterRef('pk')), 'course'),
        )

        if user.is_authenticated and user.is_staff:
            return qs
        visible = ~Q(status='DRAFT')
        if user.is_authenticated:
            visible |= Q(instructor=user)
            qs = qs.annotate(_viewer_enrolled=Exists(
                Enrollment.objects.filter(course=OuterRef('pk'), user=user)
            ))
            visible |= Q(_viewer_enrolled=True)
        return qs.filter(visible)

    def get_permissions(self):
        if self.action == 'manual_enroll':
            return [permissions.IsAdminUser()]
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsInstructorOrReadOnly()]
        return [permissions.AllowAny()]

    def perform_create(self, serializer):
        # Assign current user as instructor if they are creating the course
        serializer.save(instructor=self.request.user)

    def perform_destroy(self, instance):
        # Deleting a course cascades its enrollments and progress, cutting
        # off students who paid for it.  Archive instead.
        if instance.enrollments.exists():
            raise ValidationError({
                'message': 'This course has enrolled students and cannot be deleted. '
                           'Set its status to Archived instead.'
            })
        instance.delete()

    lookup_field = 'id' # Use id for most things (like delete)

    def get_object(self):
        """
        Support both ID and Slug as lookups.
        If lookup is numeric, assume ID; otherwise assume Slug.
        """
        queryset = self.filter_queryset(self.get_queryset())
        lookup_url_kwarg = self.lookup_url_kwarg or self.lookup_field
        lookup_value = self.kwargs[lookup_url_kwarg]

        if lookup_value.isdigit():
            # If it's a digit, look by ID
            filter_kwargs = {self.lookup_field: lookup_value}
        else:
            # Otherwise look by slug
            filter_kwargs = {'slug': lookup_value}

        obj = get_object_or_404(queryset, **filter_kwargs)
        self.check_object_permissions(self.request, obj)
        return obj

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated], url_path='my-taught-courses')
    def my_taught_courses(self, request):
        """
        Courses the caller manages (all courses for staff).  Unpaginated:
        dashboards use this list for course pickers and need every course.
        """
        qs = self.get_queryset()
        if request.user.is_staff:
            courses = qs.all()
        elif request.user.is_mentor:
            courses = qs.filter(instructor=request.user)
        else:
            courses = qs.none()

        serializer = self.get_serializer(courses.order_by('-created_at'), many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'], url_path='by-category')
    def by_category(self, request):
        """Public catalogue (unpaginated).  Optional ?category=<slug> filter."""
        courses = self.get_queryset().order_by('-is_popular', '-created_at')
        serializer = self.get_serializer(courses, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def stats(self, request):
        """
        GET /api/v1/courses/stats/

        Server-side aggregates for the admin and instructor dashboards, so
        they no longer download every enrollment and payment to add them up
        in the browser (which also only ever saw the first page).

        Staff: every course.  Instructors: their own courses.
        Revenue = sum of successful payments linked to the course.
        """
        from payments.models import Payment

        user = request.user
        if user.is_staff:
            courses = Course.objects.all()
        elif user.is_mentor:
            courses = Course.objects.filter(instructor=user)
        else:
            raise PermissionDenied('Only instructors and admins can view course statistics.')

        paid = Payment.objects.filter(course=OuterRef('pk'), status='success')
        courses = courses.annotate(
            enrollments_total=_count_subquery(
                Enrollment.objects.filter(course=OuterRef('pk')), 'course'),
            enrollments_active=_count_subquery(
                Enrollment.objects.filter(course=OuterRef('pk'), status='active'), 'course'),
            enrollments_completed=_count_subquery(
                Enrollment.objects.filter(course=OuterRef('pk'), status='completed'), 'course'),
            revenue=Coalesce(
                Subquery(
                    paid.order_by().values('course').annotate(s=Sum('amount')).values('s')[:1]
                ),
                Decimal('0'),
            ),
        ).order_by('-created_at')

        rows = [
            {
                'id': c.id,
                'title': c.title,
                'slug': c.slug,
                'status': c.status,
                'price': c.price,
                'is_free': c.is_free,
                'enrollments': c.enrollments_total,
                'active': c.enrollments_active,
                'completed': c.enrollments_completed,
                'revenue': c.revenue,
            }
            for c in courses
        ]
        course_ids = [r['id'] for r in rows]
        enrollments = Enrollment.objects.filter(course_id__in=course_ids)
        recent = (
            enrollments.select_related('user', 'course')
            .order_by('-enrolled_at')[:5]
        )

        return Response({
            'total_courses': len(rows),
            'live_courses': sum(1 for r in rows if r['status'] == 'LIVE'),
            'total_enrollments': sum(r['enrollments'] for r in rows),
            'completed_enrollments': sum(r['completed'] for r in rows),
            'unique_students': enrollments.values('user').distinct().count(),
            'total_revenue': sum((r['revenue'] for r in rows), Decimal('0')),
            'courses': rows,
            'recent_enrollments': [
                {
                    'id': e.id,
                    'student_email': e.user.email,
                    'student_name': e.user.get_full_name(),
                    'course_id': e.course_id,
                    'course_title': e.course.title,
                    'enrolled_at': e.enrolled_at,
                    'status': e.status,
                }
                for e in recent
            ],
        })

    @action(detail=True, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def content(self, request, **kwargs):
        """
        Secure endpoint to get full course content (videos, resources).
        Only accessible if enrolled.  Weeks the student has not unlocked
        are returned with their paid material removed, so this endpoint
        cannot be used to skip the pacing enforced by /weeks/.
        """
        course = self.get_object()
        user = request.user
        is_privileged = user.is_staff or user.is_superuser or course.instructor_id == user.id

        enrollment = None
        if not is_privileged:
            enrollment = Enrollment.objects.filter(
                user=user, course=course, status__in=ACCESS_STATUSES
            ).first()
            if not enrollment:
                return Response(
                    {'message': 'You must be enrolled to access this content.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        data = CourseContentSerializer(course, context={'request': request}).data
        if enrollment:
            data = _redact_locked_modules(data, unlocked_module_ids(course, enrollment))
        return Response(data)

    @action(detail=True, methods=['get'], permission_classes=[permissions.IsAuthenticated], url_path='preview-content')
    def preview_content(self, request, **kwargs):
        """
        Instructor/Admin preview endpoint.
        Returns the same full payload as student learning view, but only for:
        - course instructor
        - admin/staff users
        """
        course = self.get_object()
        user = request.user

        is_admin = user.is_staff or user.is_superuser
        is_owner = course.instructor_id == user.id

        if not (is_admin or is_owner):
            return Response(
                {'message': 'Only the course instructor or admin can preview this course as a student.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = CourseContentSerializer(course, context={'request': request})
        return Response(serializer.data)

    @action(detail=True, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def weeks(self, request, **kwargs):
        """Return weekly content with lock/unlock status for enrolled student.
        
        Self-paced: Each week unlocks when all lessons in the previous week are completed.
        Scheduled: Each week unlocks N weeks after the student's enrollment date.
        Week 1 is always unlocked.
        """
        course = self.get_object()
        user = request.user
        is_privileged = user.is_staff or user.is_superuser or course.instructor_id == user.id

        if is_privileged:
            enrollment = Enrollment.objects.filter(user=user, course=course).first()
        else:
            enrollment = Enrollment.objects.filter(
                user=user, course=course, status__in=ACCESS_STATUSES
            ).first()
            if not enrollment:
                return Response(
                    {'message': 'You must be enrolled to access this content.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        # Prefetch all nested relations in a handful of queries instead of N+1
        modules = course.modules.prefetch_related(
            Prefetch('lessons', queryset=Lesson.objects.order_by('order')),
            'assignments',
            'resources',
            'live_sessions',
        ).order_by('order')

        # Get completed lesson IDs (single query)
        completed_lesson_ids = set()
        if enrollment:
            completed_lesson_ids = set(
                LessonCompletion.objects.filter(enrollment=enrollment)
                .values_list('lesson_id', flat=True)
            )

        weeks_data = []
        unlocks = compute_week_unlocks(
            course, modules, enrollment, completed_lesson_ids, bypass_locks=is_privileged
        )
        for idx, (module, is_unlocked, all_done, completed_in_week) in enumerate(unlocks):
            lessons_data = []
            for lesson in module.lessons.all():
                lesson_data = {
                    'id': lesson.id,
                    'title': lesson.title,
                    'duration': lesson.duration,
                    'is_completed': lesson.id in completed_lesson_ids,
                    'is_accessible': is_unlocked,
                    'order': lesson.order,
                }
                # Include full content only for unlocked weeks
                if is_unlocked:
                    lesson_data['content'] = lesson.content
                    lesson_data['video_url'] = lesson.video_url
                lessons_data.append(lesson_data)

            # Gather assignments, resources, live sessions for this week
            assignments_data = [
                {
                    'id': a.id,
                    'title': a.title,
                    'description': a.description if is_unlocked else '',
                    'due_date': a.due_date.isoformat() if a.due_date else None,
                    'resource_url': a.resource_url if is_unlocked else None,
                }
                for a in module.assignments.all()
            ]
            resources_data = [
                {
                    'id': r.id,
                    'title': r.title,
                    'file_url': r.file_url if is_unlocked else None,
                }
                for r in module.resources.all()
            ]
            live_sessions_data = [
                {
                    'id': ls.id,
                    'title': ls.title,
                    'description': ls.description,
                    'date_time': ls.date_time.isoformat() if ls.date_time else None,
                    'zoom_link': ls.zoom_link if is_unlocked else None,
                    'recording_url': ls.recording_url if is_unlocked else None,
                }
                for ls in module.live_sessions.all()
            ]

            weeks_data.append({
                'id': module.id,
                'week_number': idx + 1,
                'title': module.title,
                'description': module.description,
                'is_unlocked': is_unlocked,
                'is_current': False,
                'all_completed': all_done,
                'completed_count': len(completed_in_week),
                'total_count': len(lessons_data),
                'lessons': lessons_data,
                'assignments': assignments_data,
                'resources': resources_data,
                'live_sessions': live_sessions_data,
            })

        # Mark the current week (first unlocked with lessons left to do)
        for w in weeks_data:
            if w['is_unlocked'] and w['completed_count'] < w['total_count']:
                w['is_current'] = True
                break

        return Response({
            'course_id': course.id,
            'course_title': course.title,
            'course_slug': course.slug,
            'pacing_type': course.pacing_type,
            'total_weeks': len(weeks_data),
            'weeks': weeks_data,
        })

    @action(
        detail=True,
        methods=['get'],
        url_path='students',
        permission_classes=[permissions.IsAuthenticated],
    )
    def students(self, request, **kwargs):
        """
        GET /api/v1/courses/{id}/students/

        Returns a paginated list of all students enrolled in this course.
        Accessible to the course instructor and any admin/staff user.
        """
        course = self.get_object()
        user = request.user

        is_admin = user.is_staff or user.is_superuser
        is_owner = course.instructor_id == user.id

        if not (is_admin or is_owner):
            return Response(
                {'message': 'Only the course instructor or an admin can view enrolled students.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        enrollments = (
            Enrollment.objects
            .filter(course=course)
            .select_related('user')
            .annotate(
                total_lessons=_count_subquery(
                    Lesson.objects.filter(module__course=OuterRef('course')), 'module__course'),
                completed_count=_count_subquery(
                    LessonCompletion.objects.filter(enrollment=OuterRef('pk')), 'enrollment'),
            )
            .order_by('-enrolled_at')
        )

        page = self.paginate_queryset(enrollments)
        if page is not None:
            serializer = _EnrollmentRosterSerializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        serializer = _EnrollmentRosterSerializer(enrollments, many=True)
        return Response({
            'course_id': course.id,
            'course_title': course.title,
            'total_students': enrollments.count(),
            'students': serializer.data,
        })

    @action(
        detail=True,
        methods=['post'],
        url_path='manual-enroll',
        permission_classes=[permissions.IsAdminUser],
    )
    def manual_enroll(self, request, **kwargs):
        """
        POST /api/v1/courses/{id}/manual-enroll/

        Allows admins to manually enroll a student who paid via an external
        method (GlobalPay, M-Pesa Global, bank transfer, etc.).

        Request body:
          {
            "user_id": 42,
            "payment_method": "globalpay",   // globalpay | mpesa_global | manual | card | mpesa
            "amount": 5000,                  // amount received
            "notes": "GlobalPay ref #GP123"  // optional admin notes
          }

        Creates a Payment record (status='success') and an Enrollment atomically.
        A previously revoked (dropped) enrollment is reactivated.
        The student's role is promoted to STUDENT if they were a READER.
        """
        from decimal import InvalidOperation
        from django.contrib.auth import get_user_model
        from django.utils import timezone
        from payments.models import Payment

        User = get_user_model()
        course = self.get_object()

        user_id = request.data.get('user_id')
        payment_method = request.data.get('payment_method', 'manual')
        notes = request.data.get('notes', '')

        if not user_id:
            return Response({'message': 'user_id is required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            amount = Decimal(str(request.data.get('amount', 0) or 0))
        except (InvalidOperation, ValueError):
            amount = Decimal('-1')
        if amount < 0:
            return Response({'message': 'amount must be a non-negative number.'},
                            status=status.HTTP_400_BAD_REQUEST)

        valid_methods = [m[0] for m in Payment.PAYMENT_METHOD]
        if payment_method not in valid_methods:
            return Response(
                {'message': f'Invalid payment_method. Choices: {valid_methods}'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        student = get_object_or_404(User, pk=user_id)

        if Enrollment.objects.filter(
            user=student, course=course, status__in=ACCESS_STATUSES
        ).exists():
            return Response(
                {'message': f'{student.email} is already enrolled in this course.'},
                status=status.HTTP_409_CONFLICT,
            )

        import uuid as _uuid
        with transaction.atomic():
            payment = Payment.objects.create(
                user=student,
                course=course,
                amount=amount,
                reference=f'MANUAL-{_uuid.uuid4().hex[:12].upper()}',
                email=student.email,
                status='success',
                provider='manual',
                payment_method=payment_method,
                notes=notes,
                enrolled_by=request.user,
                verified_at=timezone.now(),
            )
            enrollment, _ = grant_enrollment(student, course)

        return Response({
            'message': f'{student.email} has been enrolled in "{course.title}".',
            'enrollment_id': enrollment.id,
            'payment_reference': payment.reference,
            'student': {
                'id': student.id,
                'email': student.email,
                'name': student.get_full_name(),
                'user_type': student.user_type,
            },
        }, status=status.HTTP_201_CREATED)


class EnrollmentPagination(PageNumberPagination):
    """Enrollment lists — admin dashboards can request larger pages
    via ?page_size=N so the full student roster is visible."""
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 1000


class EnrollmentViewSet(viewsets.ModelViewSet):
    """
    Enrollments are created by the free-enroll POST, Paystack verify/webhook,
    or admin manual-enroll.  They are never edited through the API (status
    and course are read-only), and only staff may revoke (DELETE) one.
    """
    serializer_class = EnrollmentSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = EnrollmentPagination
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def get_queryset(self):
        """
        Progress counts come from correlated subqueries instead of
        Count() over JOINs (which multiplied enrollments × lessons ×
        completions rows).  course_details uses the lightweight course
        serializer, so no curriculum prefetch is needed.
        """
        qs = Enrollment.objects.select_related('user').prefetch_related(
            # One query for all course cards, with their counts annotated
            # (select_related would leave CourseListSerializer to count per row).
            Prefetch('course', queryset=annotate_course_counts(
                Course.objects.select_related('instructor'))),
            'completed_lessons',          # for completed lesson IDs list
        ).annotate(
            total_lessons=_count_subquery(
                Lesson.objects.filter(module__course=OuterRef('course')), 'module__course'),
            completed_count=_count_subquery(
                LessonCompletion.objects.filter(enrollment=OuterRef('pk')), 'enrollment'),
        )

        # Optional ?course=<id> filter (admin/instructor course roster drill-down)
        course_id = self.request.query_params.get('course')
        if course_id:
            qs = qs.filter(course_id=course_id)

        # Newest enrollments first so freshly joined students appear
        # immediately on page 1 of the admin dashboard student lists.
        qs = qs.order_by('-enrolled_at')

        if self.request.user.is_staff:
            return qs
        # Instructors see enrollments for courses they teach
        from users.models import CustomUser
        if self.request.user.user_type == CustomUser.UserType.MENTOR:
            return qs.filter(
                Q(user=self.request.user) |
                Q(course__instructor=self.request.user)
            )
        return qs.filter(user=self.request.user)

    def create(self, request, *args, **kwargs):
        """Free-course self-enrollment.  Paid courses go through Paystack."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        course = serializer.validated_data['course']
        user = request.user

        if course.status != 'LIVE' and not user.is_staff:
            raise PermissionDenied('This course is not open for enrollment.')

        # Security: Prevent direct enrollment in paid courses via API
        if course.requires_payment and not user.is_staff:
            # Paid enrollments must go through the payment verification flow
            raise PermissionDenied("Direct enrollment is restricted for paid courses. Please complete payment.")

        if Enrollment.objects.filter(user=user, course=course, status__in=ACCESS_STATUSES).exists():
            raise PermissionDenied("You are already enrolled in this course.")

        enrollment, _ = grant_enrollment(user, course)
        enrollment = self.get_queryset().get(pk=enrollment.pk)
        return Response(self.get_serializer(enrollment).data, status=status.HTTP_201_CREATED)

    def destroy(self, request, *args, **kwargs):
        # Revoking access is an admin decision (refund, chargeback, abuse).
        # Payment records are kept; only the enrollment is removed.
        if not request.user.is_staff:
            raise PermissionDenied('Only admins can revoke an enrollment.')
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['get'])
    def check(self, request):
        """Enrollment for the current user and ?courseSlug=.  (userId is ignored.)"""
        course_slug = request.query_params.get('courseSlug')
        
        if not course_slug:
             return Response({'message': 'Missing parameters'}, status=status.HTTP_400_BAD_REQUEST)
        
        enrollment = self.get_queryset().filter(
            user=request.user,
            course__slug=course_slug,
            status__in=ACCESS_STATUSES,
        ).first()
        
        if enrollment:
            data = self.get_serializer(enrollment).data
            data['isEnrolled'] = True
            return Response(data)
        return Response({'isEnrolled': False, 'message': 'Not enrolled'}, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='my-courses')
    def my_courses(self, request):
        enrollments = self.get_queryset().filter(
            user=request.user, status__in=ACCESS_STATUSES
        ).order_by('-enrolled_at')
        serializer = self.get_serializer(enrollments, many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['post'], url_path='complete-lesson')
    def complete_lesson(self, request, pk=None):
        enrollment = self.get_object()
        lesson_id = request.data.get('lesson_id')

        # Instructors can read their students' enrollments but must not
        # record progress on their behalf.
        if enrollment.user_id != request.user.id:
            raise PermissionDenied('You can only record progress on your own enrollment.')
        if enrollment.status not in ACCESS_STATUSES:
            raise PermissionDenied('This enrollment is not active.')
        
        if not lesson_id:
            return Response({'message': 'Lesson ID required'}, status=status.HTTP_400_BAD_REQUEST)
            
        lesson = get_object_or_404(
            Lesson.objects.select_related('module__course'), id=lesson_id
        )
        
        # Verify lesson belongs to course (no extra queries thanks to select_related)
        if lesson.module.course_id != enrollment.course_id:
             return Response({'message': 'Invalid lesson for this course'}, status=status.HTTP_400_BAD_REQUEST)

        if lesson.module_id not in unlocked_module_ids(lesson.module.course, enrollment):
            return Response({'message': 'This lesson is not unlocked yet.'}, status=status.HTTP_403_FORBIDDEN)
             
        LessonCompletion.objects.get_or_create(enrollment=enrollment, lesson=lesson)

        # Compute fresh progress for this single enrollment (2 queries).
        # List views use queryset annotations instead, so no N+1 there.
        total = Lesson.objects.filter(
            module__course_id=enrollment.course_id
        ).count()
        completed_ids = list(
            LessonCompletion.objects.filter(enrollment=enrollment)
            .values_list('lesson_id', flat=True)
        )
        completed = len(completed_ids)

        # Record course completion so admins can report completion rates.
        if total and completed >= total and enrollment.status != 'completed':
            enrollment.status = 'completed'
            enrollment.save(update_fields=['status', 'updated_at'])

        return Response({
            'message': 'Lesson marked as complete',
            'enrollment_status': enrollment.status,
            'progress': {
                'completed_count': completed,
                'total_count': total,
                'completed_lessons': completed_ids,
                'percentage': round(
                    (completed / total) * 100, 1
                ) if total > 0 else 0,
            },
        })


# ──────────── Module-content CRUD ViewSets ────────────

class _ModuleContentViewSet(viewsets.ModelViewSet):
    """
    Shared behaviour for instructor content CRUD (lessons, live sessions,
    resources, assignments).

    These endpoints are for course staff only.  Students read content via
    /courses/{id}/content/ and /weeks/, which enforce enrollment and week
    locks, so anonymous and student callers get an empty queryset here.
    """
    permission_classes = [IsModuleContentInstructor]
    model = None
    ordering = ()

    def get_queryset(self):
        qs = self.model.objects.select_related('module__course__instructor')
        course_id = self.request.query_params.get('course')
        module_id = self.request.query_params.get('module')
        if course_id:
            qs = qs.filter(module__course_id=course_id)
        if module_id:
            qs = qs.filter(module_id=module_id)
        user = self.request.user
        if not user.is_authenticated:
            return qs.none()
        if not user.is_staff:
            qs = qs.filter(module__course__instructor=user)
        return qs.order_by(*self.ordering) if self.ordering else qs.order_by('pk')

    def _check_module_owner(self, serializer):
        module = serializer.validated_data.get('module')
        user = self.request.user
        if module is not None and not user.is_staff and module.course.instructor_id != user.id:
            raise PermissionDenied('You can only add content to courses you teach.')

    def perform_create(self, serializer):
        self._check_module_owner(serializer)
        serializer.save()

    def perform_update(self, serializer):
        self._check_module_owner(serializer)
        serializer.save()


class LessonViewSet(_ModuleContentViewSet):
    """CRUD for individual lessons.  Filter with ?course=ID or ?module=ID."""
    serializer_class = LessonDetailSerializer
    model = Lesson
    ordering = ('module__order', 'order')


class LiveSessionViewSet(_ModuleContentViewSet):
    """CRUD for live sessions.  Filter with ?course=ID or ?module=ID."""
    serializer_class = LiveSessionDetailSerializer
    model = LiveSession
    ordering = ('date_time',)


class ResourceViewSet(_ModuleContentViewSet):
    """CRUD for downloadable resources.  Filter with ?course=ID or ?module=ID."""
    serializer_class = ResourceDetailSerializer
    model = Resource


class AssignmentViewSet(_ModuleContentViewSet):
    """CRUD for assignments.  Filter with ?course=ID or ?module=ID."""
    serializer_class = AssignmentDetailSerializer
    model = Assignment
