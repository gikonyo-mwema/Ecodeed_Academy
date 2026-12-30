"""
Shared course-access rules.

Every path that grants or checks access to paid course content (free enroll,
Paystack verify, Paystack webhook, admin manual enroll, /content/, /weeks/,
complete-lesson) goes through these helpers so the rules cannot drift apart.
"""

from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from .models import Enrollment, LessonCompletion

# Enrollment statuses that keep course content accessible.  A student who
# finished the course keeps access to review material.
ACCESS_STATUSES = ('active', 'completed')


def compute_week_unlocks(course, modules, enrollment, completed_lesson_ids, bypass_locks=False):
    """
    Return [(module, is_unlocked, all_done, completed_in_week)] for ordered modules.

    Self-paced: a week unlocks when every lesson in the previous week is complete.
    A week without lessons has nothing to complete, so it passes the unlock on.
    Weekly: week N+1 unlocks N weeks after enrollment, however fast the student
    works.  Week 1 is always unlocked.
    """
    result = []
    prev_week_complete = True
    for idx, module in enumerate(modules):
        lesson_ids = [lesson.id for lesson in module.lessons.all()]
        completed_in_week = [lid for lid in lesson_ids if lid in completed_lesson_ids]
        all_done = len(lesson_ids) > 0 and len(completed_in_week) == len(lesson_ids)

        if bypass_locks or idx == 0:
            is_unlocked = True
        elif course.pacing_type == 'self_paced':
            is_unlocked = prev_week_complete
        else:
            enroll_date = enrollment.enrolled_at if enrollment else timezone.now()
            is_unlocked = timezone.now() >= enroll_date + timedelta(weeks=idx)

        result.append((module, is_unlocked, all_done, completed_in_week))
        prev_week_complete = all_done or (not lesson_ids and is_unlocked)
    return result


def unlocked_module_ids(course, enrollment):
    """Set of module IDs the enrollment may currently open."""
    modules = course.modules.prefetch_related('lessons').order_by('order')
    completed = set(
        LessonCompletion.objects.filter(enrollment=enrollment).values_list('lesson_id', flat=True)
    )
    return {
        module.id
        for module, is_unlocked, _, _ in compute_week_unlocks(course, modules, enrollment, completed)
        if is_unlocked
    }


def grant_enrollment(user, course):
    """
    Idempotently give `user` access to `course`.

    - Creates the enrollment, or reactivates a dropped one (e.g. student pays
      again after an admin revoked access).
    - Promotes READER accounts to STUDENT.
    - Safe against double submits / verify+webhook races on the unique
      (user, course) constraint.

    Returns (enrollment, created).
    """
    from users.models import CustomUser

    with transaction.atomic():
        try:
            with transaction.atomic():
                enrollment, created = Enrollment.objects.get_or_create(
                    user=user, course=course, defaults={'status': 'active'}
                )
        except IntegrityError:
            enrollment, created = Enrollment.objects.get(user=user, course=course), False

        if not created and enrollment.status == 'dropped':
            enrollment.status = 'active'
            enrollment.save(update_fields=['status', 'updated_at'])

        if user.user_type == CustomUser.UserType.READER:
            user.user_type = CustomUser.UserType.STUDENT
            user.save(update_fields=['user_type'])

    return enrollment, created
