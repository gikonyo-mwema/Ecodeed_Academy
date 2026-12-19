"""
Email campaign scenarios at Ecodeed scale.

Covers admin broadcasts, instructor course updates and services outreach
(pasted lists) end to end: API, serializer, Celery task (run eagerly),
delivery logs, unsubscribe and opt-outs. Brevo is replaced by FakeBrevo,
so nothing is sent.

Dataset: 10 courses x 200 students, 10 instructors, 2 admins, course leads
(some without consent, some for two courses, some already enrolled) and
newsletter rows (some unsubscribed).
"""
import datetime
from unittest import mock

from django.apps import apps as django_apps
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from sib_api_v3_sdk.rest import ApiException

from config.celery import app as celery_app
from courses.models import Course, Enrollment
from leads.models import Lead
from messages_app.models import EmailCampaign, EmailDeliveryLog, MarketingOptOut, NewsletterSubscriber
from messages_app.tasks import dispatch_due_campaigns, send_bulk_broadcast

User = get_user_model()
B = '/api/v1/messages/broadcast/'
UNSUB_STUDENTS = {f'student{1500 + i}@mail.com' for i in range(10)}


def notify_url(course_id):
    return f'/api/v1/courses/{course_id}/notify/'


class FakeBrevo:
    def __init__(self, fail=None):
        self.calls, self.fail = [], fail or {}

    def send_transac_email(self, email):
        idx = len(self.calls)
        self.calls.append(email)
        if idx in self.fail:
            raise self.fail[idx]

    def delivered(self):
        """Addresses in calls that did not raise."""
        out = []
        for i, c in enumerate(self.calls):
            if i in self.fail:
                continue
            if c.message_versions:
                out += [v.to[0]['email'] for v in c.message_versions]
            else:
                out += [r['email'] for r in (c.bcc or [])]
        return out


@override_settings(BREVO_API_KEY='k', BREVO_SENDER_EMAIL='hello@ecodeed.com', BREVO_SENDER_NAME='Ecodeed',
                   CELERY_TASK_ALWAYS_EAGER=True, SITE_URL='https://ecodeed.com')
class Base(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls._celery_conf = (celery_app.conf.task_always_eager, celery_app.conf.task_eager_propagates)
        celery_app.conf.task_always_eager = True
        celery_app.conf.task_eager_propagates = True

    @classmethod
    def tearDownClass(cls):
        celery_app.conf.task_always_eager, celery_app.conf.task_eager_propagates = cls._celery_conf
        super().tearDownClass()

    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(email='admin@ecodeed.com', password='x', first_name='A', last_name='D')
        cls.admin2 = User.objects.create_superuser(email='admin2@ecodeed.com', password='x', first_name='B', last_name='E')
        User.objects.bulk_create([User(email=f'mentor{i}@ecodeed.com', first_name='M', last_name=str(i),
                                       user_type='MENTOR', password='!') for i in range(10)])
        cls.mentors = [User.objects.get(email=f'mentor{i}@ecodeed.com') for i in range(10)]
        User.objects.bulk_create([User(email=f'student{i}@mail.com', first_name='S', last_name=str(i),
                                       user_type='STUDENT', password='!') for i in range(2000)])
        by_email = {u.email: u for u in User.objects.filter(user_type='STUDENT')}
        cls.students = [by_email[f'student{i}@mail.com'] for i in range(2000)]
        cls.courses = [Course.objects.create(title=f'Course {i}', short_description='x', category='specialized',
                                             status='LIVE', instructor=cls.mentors[i]) for i in range(10)]
        Enrollment.objects.bulk_create([Enrollment(user=s, course=c, status='active')
                                        for ci, c in enumerate(cls.courses)
                                        for s in cls.students[ci * 200:(ci + 1) * 200]])
        c0 = cls.courses[0]
        Enrollment.objects.filter(course=c0, user__in=cls.students[0:20]).update(status='completed')
        Enrollment.objects.filter(course=c0, user__in=cls.students[20:30]).update(status='paused')
        User.objects.filter(id__in=[s.id for s in cls.students[30:35]]).update(is_active=False)
        Enrollment.objects.bulk_create([Enrollment(user=s, course=cls.courses[2], status='active')
                                        for s in cls.students[200:250]])
        leads = [Lead(email=f'lead{i}@mail.com', phone='0700', course_id=cls.courses[i % 10].id,
                      marketing_consent=i < 200) for i in range(300)]
        leads += [Lead(email=f'lead{i}@mail.com', phone='0700', course_id=cls.courses[(i + 1) % 10].id,
                       marketing_consent=True) for i in range(50)]
        leads += [Lead(email=f'Student{i + 500}@mail.com', phone='0700', course_id=cls.courses[i % 10].id,
                       marketing_consent=True) for i in range(30)]
        Lead.objects.bulk_create(leads)
        NewsletterSubscriber.objects.bulk_create(
            [NewsletterSubscriber(email=f'news{i}@mail.com', status='active') for i in range(150)]
            + [NewsletterSubscriber(email=e, status='unsubscribed') for e in UNSUB_STUDENTS])
        # Run the 0010 backfill the way the migration would.
        import importlib
        mig = importlib.import_module('messages_app.migrations.0010_course_update_partial_and_optout_backfill')
        mig.backfill_opt_outs(django_apps, None)

    def setUp(self):
        cache.clear()

    def as_(self, user):
        c = APIClient()
        if user:
            c.force_authenticate(user)
        return c

    def post_campaign(self, payload, user=None, brevo=None):
        brevo = brevo or FakeBrevo()
        with mock.patch('messages_app.email_utils._get_api_instance', return_value=brevo):
            r = self.as_(user or self.admin).post(B, {'subject': 'Hi', 'body': '<p>Hi</p>', **payload}, format='json')
        return r, brevo

    def action(self, cid, name, user=None, brevo=None):
        brevo = brevo or FakeBrevo()
        with mock.patch('messages_app.email_utils._get_api_instance', return_value=brevo):
            r = self.as_(user or self.admin).post(f'{B}{cid}/{name}/')
        return r, brevo

    def preview(self, payload):
        r = self.as_(self.admin).post(B + 'preview/', {'subject': 'Hi', 'body': 'x', **payload}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        return r.data

    def notify(self, mentor, course, body='<p>Week 3 is live</p>', brevo=None):
        brevo = brevo or FakeBrevo()
        with mock.patch('messages_app.email_utils._get_api_instance', return_value=brevo):
            r = self.as_(mentor).post(notify_url(course.id), {'subject': 'Update', 'body': body}, format='json')
        return r, brevo


class AdminAudienceTests(Base):
    def test_A01_all_students_requires_approval(self):
        r, brevo = self.post_campaign({'audience_type': 'all_students'})
        self.assertEqual(r.status_code, 202, r.data)
        self.assertEqual(r.data['recipients_count'], 1995 - 10)  # minus deactivated, minus opted out
        self.assertEqual(len(brevo.calls), 0)

    def test_A02_second_admin_approves_and_send_completes(self):
        r, _ = self.post_campaign({'audience_type': 'all_students'})
        r2, brevo = self.action(r.data['campaign_id'], 'approve', user=self.admin2)
        self.assertEqual(r2.status_code, 200, r2.data)
        self.assertEqual(len(brevo.calls), 40)
        self.assertEqual(len(set(brevo.delivered())), 1985)
        self.assertEqual(len(brevo.delivered()), 1985)
        self.assertEqual(EmailCampaign.objects.get().status, 'sent')

    def test_A03_creator_cannot_self_approve_when_other_admin_exists(self):
        r, _ = self.post_campaign({'audience_type': 'all_students'})
        r2, brevo = self.action(r.data['campaign_id'], 'approve', user=self.admin)
        self.assertEqual(r2.status_code, 403)
        self.assertEqual(len(brevo.calls), 0)

    def test_A03b_sole_admin_can_approve(self):
        User.objects.filter(pk=self.admin2.pk).update(is_staff=False)
        c = EmailCampaign.objects.create(subject='s', body='b', audience_type='all_mentors',
                                         status='approval_required', sent_by=self.admin)
        r2, brevo = self.action(c.id, 'approve', user=self.admin)
        self.assertEqual(r2.status_code, 200)

    def test_A04_double_approve_sends_once(self):
        r, _ = self.post_campaign({'audience_type': 'all_students'})
        self.action(r.data['campaign_id'], 'approve', user=self.admin2)
        r3, brevo = self.action(r.data['campaign_id'], 'approve', user=self.admin2)
        self.assertEqual(r3.status_code, 400)
        self.assertEqual(len(brevo.calls), 0)

    def test_A06_A07_A08_counts(self):
        self.assertEqual(self.preview({'audience_type': 'all_mentors'})['count'], 10)
        self.assertEqual(self.preview({'audience_type': 'newsletter'})['count'], 150)

    def test_A09_A10_leads_deduplicated(self):
        r, brevo = self.post_campaign({'audience_type': 'leads'})
        sent = brevo.delivered()
        self.assertEqual(len(sent), len(set(sent)))
        self.assertEqual(len(sent), 200)  # 230 people minus 30 already-enrolled

    def test_A11_leads_exclude_existing_students(self):
        r, brevo = self.post_campaign({'audience_type': 'leads'})
        students = {e.lower() for e in User.objects.filter(enrollments__isnull=False).values_list('email', flat=True)}
        self.assertFalse(students & set(brevo.delivered()))

    def test_A11b_course_leads_exclude_only_that_course(self):
        # student500 is a lead for course 0 but enrolled in course 2 -> still a lead for course 0
        d = self.preview({'audience_type': 'course_leads', 'lead_course_id': self.courses[0].id})
        # 20 consented + 5 two-course leads + 3 students enrolled elsewhere (not in course 0)
        self.assertEqual(d['count'], 20 + 5 + 3)

    def test_A12_invalid_lead_status_rejected(self):
        r, _ = self.post_campaign({'audience_type': 'leads', 'lead_status': 'bogus'})
        self.assertEqual(r.status_code, 400)
        self.assertIn('lead_status', r.data)
        self.assertEqual(EmailCampaign.objects.count(), 0)

    def test_A13_empty_audience_leaves_no_row(self):
        empty = Course.objects.create(title='Empty', short_description='x', category='specialized')
        r, _ = self.post_campaign({'audience_type': 'course_students', 'course': empty.id})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(EmailCampaign.objects.count(), 0)


class AdminDeliveryTests(Base):
    def test_D01_previously_unsubscribed_excluded(self):
        r, _ = self.post_campaign({'audience_type': 'all_students'})
        _, brevo = self.action(r.data['campaign_id'], 'approve', user=self.admin2)
        self.assertFalse(UNSUB_STUDENTS & set(brevo.delivered()))

    def test_D02_unsubscribe_link_personal_and_works(self):
        r, brevo = self.post_campaign({'audience_type': 'newsletter'})
        call = brevo.calls[0]
        self.assertIn('{{ params.unsubscribe_token }}', call.html_content)
        v = call.message_versions[0]
        with mock.patch('messages_app.views.sync_unsubscribe_to_brevo.delay'):
            resp = self.as_(None).get('/api/v1/messages/newsletter/unsubscribe', {'token': v.params['unsubscribe_token']})
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertTrue(MarketingOptOut.objects.filter(email=v.to[0]['email']).exists())

    def test_D04_cancel_scheduled_stops_send(self):
        when = (timezone.now() + datetime.timedelta(days=2)).isoformat()
        r, _ = self.post_campaign({'audience_type': 'all_mentors', 'scheduled_at': when})
        cid = r.data['campaign_id']
        self.action(cid, 'cancel')
        EmailCampaign.objects.filter(pk=cid).update(scheduled_at=timezone.now())
        brevo = FakeBrevo()
        with mock.patch('messages_app.email_utils._get_api_instance', return_value=brevo):
            dispatch_due_campaigns()
        self.assertEqual(len(brevo.calls), 0)
        self.assertEqual(EmailCampaign.objects.get(pk=cid).status, 'cancelled')

    def test_D05_scheduled_audience_resolved_at_send_time(self):
        when = (timezone.now() + datetime.timedelta(days=2)).isoformat()
        r, _ = self.post_campaign({'audience_type': 'course_students', 'course': self.courses[3].id, 'scheduled_at': when})
        late = User.objects.create(email='late@mail.com', user_type='STUDENT', password='!')
        Enrollment.objects.create(user=late, course=self.courses[3], status='active')
        EmailCampaign.objects.filter(pk=r.data['campaign_id']).update(scheduled_at=timezone.now())
        brevo = FakeBrevo()
        with mock.patch('messages_app.email_utils._get_api_instance', return_value=brevo):
            dispatch_due_campaigns()
        self.assertIn('late@mail.com', brevo.delivered())

    def test_D06_network_error_then_retry_never_duplicates(self):
        lst = [f'x{i}@mail.com' for i in range(200)]
        brevo = FakeBrevo(fail={2: ConnectionResetError('reset by peer')})
        r, _ = self.post_campaign({'audience_type': 'individual', 'recipient_emails': lst}, brevo=brevo)
        camp = EmailCampaign.objects.get()
        self.assertEqual(camp.status, 'partially_sent')
        self.assertEqual(camp.recipient_count, 150)
        self.assertEqual(EmailDeliveryLog.objects.filter(status='failed').count(), 50)
        r2, brevo2 = self.action(camp.id, 'retry')
        self.assertEqual(r2.status_code, 200, r2.data)
        self.assertEqual(len(brevo2.delivered()), 50)
        self.assertFalse(set(brevo.delivered()) & set(brevo2.delivered()))
        camp.refresh_from_db()
        self.assertEqual((camp.status, camp.recipient_count), ('sent', 200))

    def test_D06b_worker_crash_midway_retry_skips_sent_batches(self):
        """Batch 2 raises something the util doesn't catch -> task dies; batch 1 must already be logged."""
        lst = [f'y{i}@mail.com' for i in range(100)]
        camp = EmailCampaign.objects.create(subject='s', body='b', audience_type='individual',
                                            recipient_emails=lst, status='sending', sent_by=self.admin)
        brevo = FakeBrevo()
        calls = {'n': 0}

        def flaky(email):
            calls['n'] += 1
            brevo.calls.append(email)
            if calls['n'] == 2:
                raise SystemExit('worker killed')
        api = mock.Mock(send_transac_email=flaky)
        with mock.patch('messages_app.email_utils._get_api_instance', return_value=api):
            try:
                send_bulk_broadcast.apply(args=[camp.id])
            except BaseException:
                pass
        self.assertEqual(EmailDeliveryLog.objects.filter(campaign=camp, status='sent').count(), 50)
        brevo2 = FakeBrevo()
        cache.clear()
        with mock.patch('messages_app.email_utils._get_api_instance', return_value=brevo2):
            send_bulk_broadcast.apply(args=[camp.id])
        self.assertEqual(len(brevo2.delivered()), 50)

    def test_D07_all_failed_is_failed(self):
        brevo = FakeBrevo(fail={0: ApiException(status=401, reason='bad key')})
        self.post_campaign({'audience_type': 'all_mentors'}, brevo=brevo)
        self.assertEqual(EmailCampaign.objects.get().status, 'failed')

    def test_D08_history_has_body(self):
        self.post_campaign({'audience_type': 'all_mentors'})
        self.assertEqual(self.as_(self.admin).get(B).data[0]['body'], '<p>Hi</p>')

    def test_D10_retry_only_for_failed_states(self):
        self.post_campaign({'audience_type': 'all_mentors'})
        r, _ = self.action(EmailCampaign.objects.get().id, 'retry')
        self.assertEqual(r.status_code, 400)


class AccessTests(Base):
    def test_P01_non_admins_blocked(self):
        for who in (self.students[40], self.mentors[0], None):
            for url in (B, B + 'preview/', B + 'test/'):
                self.assertIn(self.as_(who).post(url, {}, format='json').status_code, (401, 403))
            self.assertIn(self.as_(who).get(B).status_code, (401, 403))

    def test_P02_mentor_cannot_approve_cancel_retry(self):
        c = EmailCampaign.objects.create(subject='s', body='b', audience_type='all_mentors', status='failed')
        for a in ('approve', 'cancel', 'retry'):
            self.assertIn(self.as_(self.mentors[0]).post(f'{B}{c.id}/{a}/').status_code, (401, 403))

    def test_P06_anonymous_cannot_read_orphan_course_updates(self):
        orphan = Course.objects.create(title='Orphan', short_description='x', category='specialized', instructor=None)
        self.assertIn(self.as_(None).get(notify_url(orphan.id)).status_code, (401, 403))
        self.assertEqual(self.as_(self.mentors[0]).get(notify_url(orphan.id)).status_code, 403)

    def test_P03_P04_P05_notify_permissions(self):
        url = notify_url(self.courses[0].id)
        self.assertEqual(self.as_(self.mentors[1]).post(url, {'subject': 's', 'body': 'b'}, format='json').status_code, 403)
        self.assertEqual(self.as_(self.students[40]).post(url, {'subject': 's', 'body': 'b'}, format='json').status_code, 403)
        self.assertIn(self.as_(None).post(url, {'subject': 's', 'body': 'b'}, format='json').status_code, (401, 403))


class InstructorTests(Base):
    def test_I01_notify_reaches_cohort_with_logs(self):
        r, brevo = self.notify(self.mentors[5], self.courses[5])
        self.assertEqual(r.status_code, 202, r.data)
        self.assertEqual(len(set(brevo.delivered())), 200)
        camp = EmailCampaign.objects.get()
        self.assertTrue(camp.is_course_update)
        self.assertEqual((camp.status, camp.recipient_count), ('sent', 200))
        self.assertEqual(EmailDeliveryLog.objects.filter(campaign=camp, status='sent').count(), 200)

    def test_I04_footer_names_course_no_marketing_link(self):
        _, brevo = self.notify(self.mentors[5], self.courses[5])
        html = brevo.calls[0].html_content
        self.assertIn('enrolled in Course 5', html)
        self.assertNotIn('unsubscribe', html.lower())

    def test_I05_rate_limited(self):
        codes = [self.notify(self.mentors[5], self.courses[5])[0].status_code for _ in range(7)]
        self.assertEqual(codes[:5], [202] * 5)
        self.assertEqual(codes[5:], [429, 429])

    def test_I06_body_sanitised(self):
        evil = ('<p>Pay <b>here</b></p><a href="https://ecodeed.com/x" onclick="x()">Renew</a>'
                '<script>x()</script><img src=x onerror=alert(1)><style>p{}</style>')
        _, brevo = self.notify(self.mentors[5], self.courses[5], body=evil)
        html = brevo.calls[0].html_content
        for bad in ('<script', 'onerror', 'onclick', '<img', '<style'):
            self.assertNotIn(bad, html)
        self.assertIn('<b>here</b>', html)
        self.assertIn('href="https://ecodeed.com/x"', html)

    def test_I06b_body_only_script_rejected(self):
        r, _ = self.notify(self.mentors[5], self.courses[5], body='<script>x()</script>')
        self.assertEqual(r.status_code, 400)

    def test_I07_outage_marks_campaign_failed_and_retryable(self):
        brevo = FakeBrevo(fail={i: ApiException(status=503, reason='down') for i in range(10)})
        r, _ = self.notify(self.mentors[5], self.courses[5], brevo=brevo)
        camp = EmailCampaign.objects.get()
        self.assertEqual(camp.status, 'failed')
        r2, brevo2 = self.action(camp.id, 'retry')
        self.assertEqual(len(brevo2.delivered()), 200)

    def test_I09_multi_course_students_once(self):
        _, brevo = self.notify(self.mentors[2], self.courses[2])
        self.assertEqual(len(brevo.delivered()), 250)
        self.assertEqual(len(set(brevo.delivered())), 250)

    def test_I10_opted_out_students_still_get_course_updates(self):
        _, brevo = self.notify(self.mentors[7], self.courses[7])
        self.assertTrue(UNSUB_STUDENTS <= set(brevo.delivered()))

    def test_I11_admin_marketing_to_course_still_respects_opt_out(self):
        _, brevo = self.post_campaign({'audience_type': 'course_students', 'course': self.courses[7].id})
        self.assertFalse(UNSUB_STUDENTS & set(brevo.delivered()))


class ServicesOutreachTests(Base):
    def planners(self, n=300):
        return [f'planner{i}@nairobi-planning.co.ke' for i in range(n)]

    def test_S01_planners_300(self):
        r, brevo = self.post_campaign({'audience_type': 'individual', 'recipient_emails': self.planners()})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(len(set(brevo.delivered())), 300)

    def test_S02_developers_1200_approval(self):
        lst = [f'dev{i}@realestate.co.ke' for i in range(1200)]
        r, _ = self.post_campaign({'audience_type': 'individual', 'recipient_emails': lst})
        self.assertEqual(r.status_code, 202)
        _, brevo = self.action(r.data['campaign_id'], 'approve', user=self.admin2)
        self.assertEqual(len(set(brevo.delivered())), 1200)

    def test_S03_case_and_dupes_merged(self):
        lst = self.planners(100) + [e.upper() for e in self.planners(50)]
        r, brevo = self.post_campaign({'audience_type': 'individual', 'recipient_emails': lst})
        self.assertEqual(len(brevo.delivered()), 100)

    def test_S04_invalid_addresses_listed_in_one_message(self):
        lst = self.planners(998) + ['jane@nairobi-planning', 'not-an-email']
        r, _ = self.post_campaign({'audience_type': 'individual', 'recipient_emails': lst})
        self.assertEqual(r.status_code, 400)
        msg = r.data['recipient_emails'][0]
        self.assertIsInstance(msg, str)
        self.assertIn('jane@nairobi-planning', msg)
        self.assertIn('not-an-email', msg)
        self.assertIn('2 address', msg)

    def test_S05_display_name_format(self):
        r, brevo = self.post_campaign({'audience_type': 'individual',
                                       'recipient_emails': ['Jane Doe <Jane@X.co.ke>', 'jane@x.co.ke', 'b@y.co.ke']})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(sorted(brevo.delivered()), ['b@y.co.ke', 'jane@x.co.ke'])

    def test_S06_outreach_respects_opt_out(self):
        MarketingOptOut.objects.create(email='planner3@nairobi-planning.co.ke')
        r, brevo = self.post_campaign({'audience_type': 'individual', 'recipient_emails': self.planners(10)})
        self.assertNotIn('planner3@nairobi-planning.co.ke', brevo.delivered())


class InstructorHistoryTests(Base):
    def test_I12_history_lists_course_updates_only(self):
        self.notify(self.mentors[5], self.courses[5])
        self.post_campaign({'audience_type': 'course_students', 'course': self.courses[5].id})
        r = self.as_(self.mentors[5]).get(notify_url(self.courses[5].id))
        self.assertEqual(r.status_code, 200)
        self.assertEqual([(u['subject'], u['status'], u['recipient_count']) for u in r.data],
                         [('Update', 'sent', 200)])

    def test_I13_other_instructor_cannot_read_history(self):
        self.assertEqual(self.as_(self.mentors[1]).get(notify_url(self.courses[5].id)).status_code, 403)

    def test_I14_reading_history_is_not_rate_limited(self):
        for _ in range(8):
            self.assertEqual(self.as_(self.mentors[5]).get(notify_url(self.courses[5].id)).status_code, 200)
        self.assertEqual(self.notify(self.mentors[5], self.courses[5])[0].status_code, 202)
