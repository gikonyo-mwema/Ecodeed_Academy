from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('messages_app', '0007_emailcampaign_lead_course_id_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='announcement',
            name='expires_at',
            field=models.DateTimeField(
                blank=True,
                help_text='Optional time after which this announcement is hidden',
                null=True,
            ),
        ),
    ]