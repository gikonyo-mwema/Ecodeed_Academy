from django.core.management.base import BaseCommand

from courses.models import Course, Lesson, Module


class Command(BaseCommand):
    help = 'Seed the two-week Environmental Audit for Beginners test course'

    course_title = 'Environmental Audit for Beginners'

    curriculum = [
        (
            'Environmental Audit Foundations',
            'Build a practical foundation in environmental auditing and prepare for an audit.',
            [
                'Introduction to Environmental Auditing',
                'Audit purpose, scope, and terminology',
            ],
        ),
        (
            'Legal and Regulatory Context',
            'Explore the role of environmental regulations and compliance obligations.',
            [
                'Understanding environmental compliance',
                'Identifying applicable permits and requirements',
            ],
        ),
        (
            'Planning an Environmental Audit',
            'Learn how to define objectives, gather information, and prepare an audit plan.',
            [
                'Setting audit objectives and boundaries',
                'Creating a simple audit checklist',
            ],
        ),
        (
            'Preparing for Site Work',
            'Practice the preparation steps needed before visiting an audited site.',
            [
                'Document review and interview planning',
                'Health, safety, and site visit preparation',
            ],
        ),
        (
            'Conducting the Site Audit',
            'Learn how to observe operations, collect evidence, and record findings.',
            [
                'Site observations and evidence gathering',
                'Interviewing staff and documenting notes',
            ],
        ),
        (
            'Assessing Environmental Risks',
            'Use simple methods to identify environmental aspects, impacts, and risks.',
            [
                'Identifying environmental aspects and impacts',
                'Evaluating risks and prioritizing findings',
            ],
        ),
        (
            'Reporting Audit Findings',
            'Turn audit evidence into clear findings and practical recommendations.',
            [
                'Writing clear nonconformities and observations',
                'Building an environmental audit report',
            ],
        ),
        (
            'Corrective Action and Follow-up',
            'Close the audit cycle with corrective actions, tracking, and follow-up reviews.',
            [
                'Creating a corrective action plan',
                'Following up and verifying improvements',
            ],
        ),
    ]

    def handle(self, *args, **options):
        course, course_created = Course.objects.update_or_create(
            slug='environmental-audit-for-beginners',
            defaults={
                'title': self.course_title,
                'short_description': (
                    'A practical two-week introduction to planning, conducting, and reporting '
                    'an environmental audit.'
                ),
                'full_description': (
                    'This beginner-friendly test course introduces the complete environmental '
                    'audit cycle through short lessons, practical examples, and simple audit '
                    'activities.'
                ),
                'category': 'compliance',
                'status': 'LIVE',
                'is_free': True,
                'price': 0,
                'pacing_type': 'weekly',
                'has_certificate': False,
                'level': ['Beginner'],
                'format': ['Video', 'Practical exercises'],
                'features': [
                    'Two weeks of structured content',
                    'Eight practical modules',
                    'Dummy lessons for testing course flows',
                ],
                'target_audience': [
                    'Environmental beginners',
                    'Students and interns',
                    'New compliance officers',
                ],
                'resources': ['Audit checklist', 'Sample finding notes'],
            },
        )

        for module_order, (title, description, lesson_titles) in enumerate(self.curriculum, start=1):
            module, _ = Module.objects.update_or_create(
                course=course,
                order=module_order,
                defaults={
                    'title': title,
                    'description': description,
                },
            )

            for lesson_order, lesson_title in enumerate(lesson_titles, start=1):
                Lesson.objects.update_or_create(
                    module=module,
                    order=lesson_order,
                    defaults={
                        'title': lesson_title,
                        'content': (
                            f'This is dummy lesson content for testing the course experience. '
                            f'Learners will explore {lesson_title.lower()} through a short '
                            'reading and a practical reflection activity.'
                        ),
                        'duration': 600,
                        'is_free_preview': module_order == 1 and lesson_order == 1,
                    },
                )

        self.stdout.write(
            self.style.SUCCESS(
                f"{'Created' if course_created else 'Updated'} '{course.title}' "
                f'with {len(self.curriculum)} modules and '
                f'{sum(len(item[2]) for item in self.curriculum)} lessons.'
            )
        )