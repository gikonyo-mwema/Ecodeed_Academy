"""
Course access, enrollment and progress tests.

Cover the paywall (what anonymous/unenrolled users can see), enrollment
rules, week locks, progress, instructor/admin boundaries and the stats
endpoint.
"""

from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from payments.models import Payment
from .models import Course, Enrollment, Lesson, LessonCompletion, LiveSession, Module

User = get_user_model()


class CourseFixtureMixin:
    def setUp(self):
        self.admin = User.objects.create_superuser(email='admin@example.com', password='pw-12345678')
        self.mentor = User.objects.create_user(
            email='mentor@example.com', password='pw-12345678', user_type='MENTOR')
        self.other_mentor = User.objects.create_user(
            email='other@example.com', password='pw-12345678', user_type='MENTOR')
        self.student = User.objects.create_user(email='student@example.com', password='pw-12345678')

        self.course = Course.objects.create(
            title='Environmental Audit', short_description='x', category='specialized',
            price=Decimal('5000'), status='LIVE', instructor=self.mentor, pacing_type='self_paced',
        )
        self.week1 = Module.objects.create(course=self.course, title='Week 1', order=0)
        self.week2 = Module.objects.create(course=self.course, title='Week 2', order=1)
        self.l1 = Lesson.objects.create(
            module=self.week1, title='Intro', video_url='https://vimeo.com/secret1',
            content='<p>paid body</p>', order=0)
        self.l2 = Lesson.objects.create(
            module=self.week2, title='Deep dive', video_url='https://vimeo.com/secret2',
            content='<p>week 2 body</p>', order=0)
        LiveSession.objects.create(
            module=self.week1, title='Office hours', date_time='2030-01-01T10:00:00Z',
            zoom_link='https://zoom.us/j/secret')

    def enroll(self, user=None, course=None):
        return Enrollment.objects.create(user=user or self.student, course=course or self.course)


class PaywallTests(CourseFixtureMixin, APITestCase):
    def test_anonymous_cannot_list_lessons_or_sessions(self):
        for url in ('/api/v1/lessons/', '/api/v1/live-sessions/',
                    '/api/v1/resources/', '/api/v1/assignments/'):
            res = self.client.get(url)
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.data['count'], 0, url)
        self.assertEqual(self.client.get(f'/api/v1/lessons/{self.l1.id}/').status_code, 404)

    def test_public_course_detail_hides_paid_links(self):
        res = self.client.get(f'/api/v1/courses/{self.course.slug}/')
        self.assertEqual(res.status_code, 200)
        body = str(res.data)
        self.assertNotIn('secret1', body)
        self.assertNotIn('paid body', body)
        self.assertNotIn('zoom.us', body)
        item = res.data['curriculum'][0]['items'][0]
        self.assertEqual(item['title'], 'Intro')
        self.assertEqual(item['type'], 'video')

    def test_public_course_hides_instructor_email(self):
        res = self.client.get(f'/api/v1/courses/{self.course.slug}/')
        self.assertNotIn('email', res.data['instructor'])
        self.assertNotIn('mentor@example.com', str(self.client.get('/api/v1/courses/by-category/').data))
        self.client.force_authenticate(self.admin)
        res = self.client.get(f'/api/v1/courses/{self.course.slug}/')
        self.assertEqual(res.data['instructor']['email'], 'mentor@example.com')

    def test_instructor_sees_full_curriculum_for_editing(self):
        self.client.force_authenticate(self.mentor)
        res = self.client.get(f'/api/v1/courses/{self.course.id}/')
        self.assertEqual(res.data['curriculum'][0]['items'][0]['video_url'], 'https://vimeo.com/secret1')

    def test_catalogue_is_light_and_hides_drafts(self):
        Course.objects.create(title='Secret draft', short_description='x', category='specialized',
                              status='DRAFT', instructor=self.mentor)
        res = self.client.get('/api/v1/courses/by-category/')
        titles = [c['title'] for c in res.data]
        self.assertEqual(titles, ['Environmental Audit'])
        self.assertNotIn('curriculum', res.data[0])
        self.assertEqual(res.data[0]['lesson_count'], 2)
        self.assertEqual(res.data[0]['module_count'], 2)

    def test_admin_catalogue_hides_courses_after_status_change(self):
        self.client.force_authenticate(self.admin)

        for status in ('DRAFT', 'ARCHIVED'):
            with self.subTest(status=status):
                course = Course.objects.create(
                    title=f'{status.title()} course', short_description='x',
                    category='specialized', status='LIVE', instructor=self.mentor,
                )
                update = self.client.patch(
                    f'/api/v1/courses/{course.id}/', {'status': status}, format='json',
                )
                self.assertEqual(update.status_code, 200, update.data)
                course.refresh_from_db()
                self.assertEqual(course.status, status)

                catalogue = self.client.get('/api/v1/courses/by-category/')
                self.assertNotIn(course.id, [item['id'] for item in catalogue.data])

    def test_draft_detail_hidden_from_public_but_not_from_enrolled_student(self):
        self.enroll()
        self.course.status = 'DRAFT'
        self.course.save()
        self.assertEqual(self.client.get(f'/api/v1/courses/{self.course.slug}/').status_code, 404)
        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.get(f'/api/v1/courses/{self.course.id}/weeks/').status_code, 200)


class EnrollmentTests(CourseFixtureMixin, APITestCase):
    def test_paid_course_cannot_be_self_enrolled(self):
        self.client.force_authenticate(self.student)
        res = self.client.post('/api/v1/enrollments/', {'course': self.course.id})
        self.assertEqual(res.status_code, 403)

    def test_zero_price_course_is_free_even_without_flag(self):
        free = Course.objects.create(title='Intro', short_description='x', category='webinar',
                                     price=0, is_free=False, status='LIVE')
        self.client.force_authenticate(self.student)
        res = self.client.post('/api/v1/enrollments/', {'course': free.id})
        self.assertEqual(res.status_code, 201)
        self.student.refresh_from_db()
        self.assertEqual(self.student.user_type, 'STUDENT')

    def test_cannot_enroll_in_unpublished_course(self):
        draft = Course.objects.create(title='Draft', short_description='x', category='webinar',
                                      is_free=True, status='DRAFT')
        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.post('/api/v1/enrollments/', {'course': draft.id}).status_code, 403)

    def test_student_cannot_move_enrollment_to_paid_course(self):
        free = Course.objects.create(title='Free', short_description='x', category='webinar',
                                     is_free=True, status='LIVE')
        enrollment = self.enroll(course=free)
        self.client.force_authenticate(self.student)
        res = self.client.patch(f'/api/v1/enrollments/{enrollment.id}/', {'course': self.course.id})
        self.assertEqual(res.status_code, 405)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.course_id, free.id)

    def test_admin_can_manually_enroll_student_and_record_payment(self):
        self.client.force_authenticate(self.admin)
        res = self.client.post(
            f'/api/v1/courses/{self.course.id}/manual-enroll/',
            {
                'user_id': self.student.id,
                'payment_method': 'mpesa',
                'amount': '5000',
                'notes': 'Paystack reference COURSE-15-123',
            },
            format='json',
        )

        self.assertEqual(res.status_code, 201, res.data)
        enrollment = Enrollment.objects.get(user=self.student, course=self.course)
        self.assertEqual(enrollment.status, 'active')
        payment = Payment.objects.get(enrolled_by=self.admin, user=self.student, course=self.course)
        self.assertEqual(payment.amount, Decimal('5000'))
        self.assertEqual(payment.status, 'success')
        self.assertIn('COURSE-15-123', payment.notes)

    def test_non_admin_cannot_manually_enroll_student(self):
        self.client.force_authenticate(self.mentor)
        res = self.client.post(
            f'/api/v1/courses/{self.course.id}/manual-enroll/',
            {'user_id': self.student.id, 'amount': '5000'},
            format='json',
        )

        self.assertEqual(res.status_code, 403)
        self.assertFalse(Enrollment.objects.filter(user=self.student, course=self.course).exists())
        self.assertFalse(Payment.objects.filter(user=self.student, course=self.course).exists())

    def test_only_admin_can_revoke(self):
        enrollment = self.enroll()
        self.client.force_authenticate(self.mentor)
        self.assertEqual(self.client.delete(f'/api/v1/enrollments/{enrollment.id}/').status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f'/api/v1/enrollments/{enrollment.id}/').status_code, 204)

    def test_admin_revoke_removes_student_access_but_keeps_payment_record(self):
        enrollment = self.enroll()
        payment = Payment.objects.create(
            user=self.student,
            course=self.course,
            amount=Decimal('5000'),
            reference='REVOKE-1',
            email=self.student.email,
            status='success',
        )

        self.client.force_authenticate(self.admin)
        res = self.client.delete(f'/api/v1/enrollments/{enrollment.id}/')
        self.assertEqual(res.status_code, 204)

        self.assertFalse(
            Enrollment.objects.filter(user=self.student, course=self.course).exists()
        )
        self.assertTrue(Payment.objects.filter(pk=payment.pk, status='success').exists())

        self.client.force_authenticate(self.student)
        my_courses = self.client.get('/api/v1/enrollments/my-courses/')
        self.assertEqual(my_courses.status_code, 200)
        self.assertEqual(my_courses.data, [])

        check = self.client.get(
            f'/api/v1/enrollments/check/?courseSlug={self.course.slug}'
        )
        self.assertEqual(check.status_code, 200)
        self.assertFalse(check.data['isEnrolled'])
        self.assertEqual(
            self.client.get(f'/api/v1/courses/{self.course.slug}/content/').status_code,
            403,
        )

    def test_student_cannot_revoke_their_own_enrollment(self):
        enrollment = self.enroll()
        self.client.force_authenticate(self.student)
        res = self.client.delete(f'/api/v1/enrollments/{enrollment.id}/')
        self.assertEqual(res.status_code, 403)
        self.assertTrue(
            Enrollment.objects.filter(pk=enrollment.pk, status='active').exists()
        )

    def test_course_with_students_cannot_be_deleted(self):
        self.enroll()
        self.client.force_authenticate(self.admin)
        res = self.client.delete(f'/api/v1/courses/{self.course.id}/')
        self.assertEqual(res.status_code, 400)
        self.assertTrue(Course.objects.filter(pk=self.course.pk).exists())


class ProgressTests(CourseFixtureMixin, APITestCase):
    def test_content_redacts_locked_weeks(self):
        self.enroll()
        self.client.force_authenticate(self.student)
        res = self.client.get(f'/api/v1/courses/{self.course.slug}/content/')
        self.assertEqual(res.status_code, 200)
        week1, week2 = res.data['modules']
        self.assertTrue(week1['is_unlocked'])
        self.assertEqual(week1['lessons'][0]['video_url'], 'https://vimeo.com/secret1')
        self.assertFalse(week2['is_unlocked'])
        self.assertIsNone(week2['lessons'][0]['video_url'])
        self.assertNotIn('secret2', str(res.data))

    def test_cannot_complete_locked_lesson_then_progress_unlocks_and_completes(self):
        enrollment = self.enroll()
        self.client.force_authenticate(self.student)
        url = f'/api/v1/enrollments/{enrollment.id}/complete-lesson/'

        self.assertEqual(self.client.post(url, {'lesson_id': self.l2.id}).status_code, 403)

        res = self.client.post(url, {'lesson_id': self.l1.id})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['progress']['percentage'], 50.0)

        res = self.client.post(url, {'lesson_id': self.l2.id})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['enrollment_status'], 'completed')

        # Completed students keep access for review.
        self.assertEqual(self.client.get(f'/api/v1/courses/{self.course.id}/weeks/').status_code, 200)
        my = self.client.get('/api/v1/enrollments/my-courses/')
        self.assertEqual(my.data[0]['progress']['completed_count'], 2)

    def test_instructor_cannot_record_progress_for_student(self):
        enrollment = self.enroll()
        self.client.force_authenticate(self.mentor)
        res = self.client.post(f'/api/v1/enrollments/{enrollment.id}/complete-lesson/',
                               {'lesson_id': self.l1.id})
        self.assertEqual(res.status_code, 403)


class InstructorBoundaryTests(CourseFixtureMixin, APITestCase):
    def test_mentor_cannot_add_lesson_to_another_mentors_course(self):
        self.client.force_authenticate(self.other_mentor)
        res = self.client.post('/api/v1/lessons/', {'module': self.week1.id, 'title': 'Hijack'})
        self.assertEqual(res.status_code, 403)
        self.client.force_authenticate(self.mentor)
        res = self.client.post('/api/v1/lessons/', {'module': self.week1.id, 'title': 'Mine'})
        self.assertEqual(res.status_code, 201)


class CurriculumEditTests(CourseFixtureMixin, APITestCase):
    def _payload(self, curriculum, **extra):
        return {
            'title': self.course.title, 'short_description': 'x', 'category': 'specialized',
            'price': '5000', 'status': 'LIVE', 'curriculum': curriculum, **extra,
        }

    def test_moving_lesson_between_modules_keeps_student_progress(self):
        enrollment = self.enroll()
        LessonCompletion.objects.create(enrollment=enrollment, lesson=self.l1)
        self.client.force_authenticate(self.mentor)
        curriculum = [
            # Week 1 removed entirely; its lesson moves into week 2.
            {'id': self.week2.id, 'title': 'Week 2', 'items': [
                {'id': self.l1.id, 'title': 'Intro'},
                {'id': self.l2.id, 'title': 'Deep dive'},
            ]},
        ]
        res = self.client.put(f'/api/v1/courses/{self.course.id}/', self._payload(curriculum), format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.l1.refresh_from_db()
        self.assertEqual(self.l1.module_id, self.week2.id)
        self.assertTrue(LessonCompletion.objects.filter(enrollment=enrollment, lesson=self.l1).exists())
        self.assertFalse(Module.objects.filter(pk=self.week1.pk).exists())

    def test_stale_edit_is_rejected(self):
        self.client.force_authenticate(self.mentor)
        res = self.client.put(
            f'/api/v1/courses/{self.course.id}/',
            self._payload([], expected_updated_at='2000-01-01T00:00:00Z'),
            format='json',
        )
        self.assertEqual(res.status_code, 409)


class StatsTests(CourseFixtureMixin, APITestCase):
    def test_stats_scoped_and_revenue_from_successful_payments(self):
        self.enroll()
        Payment.objects.create(user=self.student, course=self.course, amount=Decimal('5000'),
                               reference='R1', email='s@example.com', status='success')
        Payment.objects.create(user=self.student, course=self.course, amount=Decimal('5000'),
                               reference='R2', email='s@example.com', status='failed')
        Course.objects.create(title='Other', short_description='x', category='webinar',
                              instructor=self.other_mentor)

        self.client.force_authenticate(self.mentor)
        res = self.client.get('/api/v1/courses/stats/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['total_courses'], 1)
        self.assertEqual(res.data['total_revenue'], Decimal('5000'))
        self.assertEqual(res.data['unique_students'], 1)

        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get('/api/v1/courses/stats/').data['total_courses'], 2)

        self.client.force_authenticate(self.student)
        self.assertEqual(self.client.get('/api/v1/courses/stats/').status_code, 403)


class MinimumPriceTests(APITestCase):
    def errors(self, minimum, **data):
        from django.test import override_settings
        from courses.serializers import CourseSerializer
        course = Course.objects.create(title='Min', short_description='x', category='specialized', price=500)
        with override_settings(MIN_COURSE_PRICE=minimum):
            serializer = CourseSerializer(course, data=data, partial=True)
            serializer.is_valid()
        return serializer.errors

    def test_minimum_is_configurable(self):
        self.assertNotIn('price', self.errors(5, price='5'))
        self.assertIn('price', self.errors(5, price='4'))
        self.assertIn('price', self.errors(100, price='5'))

    def test_free_courses_and_unrelated_edits_are_allowed(self):
        self.assertEqual(self.errors(100, price='0', is_free=True), {})
        self.assertEqual(self.errors(1000, title='Renamed'), {})


class WeekUnlockTests(CourseFixtureMixin, APITestCase):
    def setUp(self):
        super().setUp()
        self.enrollment = self.enroll()
        self.client.force_authenticate(self.student)

    def weeks(self):
        return self.client.get(f'/api/v1/courses/{self.course.id}/weeks/').data['weeks']

    def unlocked(self):
        return [week['is_unlocked'] for week in self.weeks()]

    def complete(self, lesson):
        return self.client.post(
            f'/api/v1/enrollments/{self.enrollment.id}/complete-lesson/', {'lesson_id': lesson.id})

    def test_weekly_course_ignores_early_completion_and_opens_on_schedule(self):
        self.course.pacing_type = 'weekly'
        self.course.save()
        self.assertEqual(self.complete(self.l1).status_code, 200)
        self.assertEqual(self.unlocked(), [True, False])
        self.assertEqual(self.complete(self.l2).status_code, 403)

        Enrollment.objects.filter(pk=self.enrollment.pk).update(
            enrolled_at=timezone.now() - timedelta(weeks=1))
        self.assertEqual(self.unlocked(), [True, True])

    def test_self_paced_week_without_lessons_does_not_block_the_next(self):
        # Week 1 -> week 2 (no lessons) -> week 3
        self.week2.order = 2
        self.week2.save()
        Module.objects.create(course=self.course, title='Live only', order=1)
        self.assertEqual(self.unlocked(), [True, False, False])

        self.complete(self.l1)
        self.assertEqual(self.unlocked(), [True, True, True])
        self.assertEqual([week['is_current'] for week in self.weeks()], [False, False, True])
