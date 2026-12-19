"""
Management command to review elevated roles.

Until Oct 2026 the sign-up endpoint accepted a user_type, so anyone could
register as ADMIN or MENTOR. Admin access now comes only from is_staff, but
those labels may still be in the database.

Usage:
  python manage.py audit_roles
  python manage.py audit_roles --demote-unverified-admins

Lists ADMIN-labelled accounts without is_staff (no admin access, label only)
and every MENTOR (instructor) so a person can confirm each one. The flag
resets the ADMIN-without-staff accounts to READER. Instructors are never
changed automatically: demote them from the dashboard's Users tab.
"""

from django.core.management.base import BaseCommand

from users.models import CustomUser


class Command(BaseCommand):
    help = 'List ADMIN/MENTOR accounts for review; optionally demote ADMIN labels without staff'

    def add_arguments(self, parser):
        parser.add_argument(
            '--demote-unverified-admins',
            action='store_true',
            help='Set user_type=READER on ADMIN-labelled accounts that are not staff',
        )

    def handle(self, *args, **options):
        unverified_admins = CustomUser.objects.filter(
            user_type=CustomUser.UserType.ADMIN, is_staff=False,
        ).order_by('-date_joined')
        mentors = CustomUser.objects.filter(
            user_type=CustomUser.UserType.MENTOR,
        ).order_by('-date_joined')

        self._print('ADMIN label without staff access', unverified_admins)
        self._print('Instructors (MENTOR): confirm each one', mentors)

        if options['demote_unverified_admins']:
            count = unverified_admins.update(user_type=CustomUser.UserType.READER)
            self.stdout.write(self.style.SUCCESS(f'Reset {count} account(s) to READER'))

    def _print(self, title, users):
        self.stdout.write(self.style.MIGRATE_HEADING(f'{title}: {users.count()}'))
        for user in users:
            self.stdout.write(f'  {user.date_joined:%Y-%m-%d}  {user.email}')
