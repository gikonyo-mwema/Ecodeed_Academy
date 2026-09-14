# Generated migration: Replace is_live boolean with status enum

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('courses', '0015_course_icon_name'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='course',
            name='is_live',
        ),
        migrations.AddField(
            model_name='course',
            name='status',
            field=models.CharField(
                choices=[
                    ('DRAFT', 'Draft'),
                    ('LIVE', 'Live - Open for Enrollment'),
                    ('ARCHIVED', 'Archived - Existing Students Only'),
                    ('UPCOMING_COHORT', 'Upcoming Cohort - Registration Coming'),
                ],
                default='DRAFT',
                help_text='Course availability status (DRAFT, LIVE, ARCHIVED, UPCOMING_COHORT)',
                max_length=20,
            ),
        ),
    ]
