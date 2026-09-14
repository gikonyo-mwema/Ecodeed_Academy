# Data migration: Convert is_live boolean to status enum

from django.db import migrations

def convert_is_live_to_status(apps, schema_editor):
    """
    Convert is_live boolean to status enum.
    This should have happened automatically during the previous migration,
    but this ensures all courses have proper status values.
    """
    Course = apps.get_model('courses', 'Course')
    
    # Count courses that might have been set to draft
    for course in Course.objects.all():
        # Course status should already be set, but if it somehow isn't, fix it
        if not course.status:
            course.status = 'DRAFT'
            course.save()

def reverse_convert(apps, schema_editor):
    """
    Reverse: No-op since we can't recreate the is_live field
    """
    pass

class Migration(migrations.Migration):

    dependencies = [
        ('courses', '0016_remove_course_is_live_course_status'),
    ]

    operations = [
        migrations.RunPython(convert_is_live_to_status, reverse_convert),
    ]
