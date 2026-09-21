from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('messages_app', '0005_add_scheduled_at_and_scheduled_status'),
    ]

    operations = [
        migrations.AddField(
            model_name='emailcampaign',
            name='recipient_emails',
            field=models.JSONField(blank=True, default=list, help_text='Email addresses for a specific-recipient campaign.'),
        ),
        migrations.AlterField(
            model_name='emailcampaign',
            name='audience_type',
            field=models.CharField(choices=[('individual', 'Specific Recipients'), ('all_users', 'All Users'), ('all_students', 'All Students'), ('all_mentors', 'All Mentors'), ('newsletter', 'Newsletter Subscribers'), ('course_students', 'Students in a Course')], max_length=25),
        ),
    ]