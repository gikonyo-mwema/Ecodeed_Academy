/**
 * MessageStudents – Instructor dialog for emailing everyone enrolled in a course.
 *
 * Sends through POST /api/v1/courses/{id}/notify/ (queued, max 5 per hour)
 * and lists recent updates for the chosen course from the same endpoint.
 *
 * @component
 */

import React, { useEffect, useState } from 'react';
import { Modal, Button, Select, TextInput, Alert, Badge, Spinner } from 'flowbite-react';
import { apiFetch } from '../../../utils/api';
import TipTapEditor from '../../Editor/TipTapEditor';

const STATUS_BADGE = {
  sending: { color: 'warning', label: 'Sending' },
  sent: { color: 'success', label: 'Sent' },
  partially_sent: { color: 'warning', label: 'Partially sent' },
  failed: { color: 'failure', label: 'Failed' },
};

export default function MessageStudents({ show, onClose, courses, initialCourseId = '' }) {
  const [courseId, setCourseId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (show) {
      setCourseId(initialCourseId || (courses.length === 1 ? String(courses[0].id) : ''));
      setResult(null);
    }
  }, [show, initialCourseId, courses]);

  const loadHistory = async (id) => {
    if (!id) {
      setHistory([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const data = await apiFetch(`/api/v1/courses/${id}/notify/`);
      setHistory(Array.isArray(data) ? data : []);
    } catch {
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (show) loadHistory(courseId);
  }, [show, courseId]);

  const bodyHasText = body.replace(/<[^>]*>/g, '').trim().length > 0;
  const canSend = courseId && subject.trim() && bodyHasText && !sending;

  const handleSend = async () => {
    if (!canSend) return;
    setSending(true);
    setResult(null);
    try {
      const data = await apiFetch(`/api/v1/courses/${courseId}/notify/`, {
        method: 'POST',
        body: JSON.stringify({ subject: subject.trim(), body }),
      });
      setResult({ type: 'success', message: data.message });
      setSubject('');
      setBody('');
      loadHistory(courseId);
    } catch (err) {
      setResult({ type: 'failure', message: err.message || 'Unable to send the message.' });
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal show={show} onClose={onClose} size="3xl">
      <Modal.Header>Message students</Modal.Header>
      <Modal.Body>
        <div className="space-y-4">
          {result && (
            <Alert color={result.type} onDismiss={() => setResult(null)}>
              {result.message}
            </Alert>
          )}

          <div>
            <label htmlFor="message-course" className="block mb-2 text-sm font-medium text-gray-900 dark:text-white">
              Course *
            </label>
            <Select id="message-course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
              <option value="">Choose a course…</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </Select>
            <p className="mt-1 text-xs text-gray-500">
              Goes to every active student in the course. Completed and paused students are not included.
            </p>
          </div>

          <div>
            <label htmlFor="message-subject" className="block mb-2 text-sm font-medium text-gray-900 dark:text-white">
              Subject *
            </label>
            <TextInput
              id="message-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Week 3 materials are now live"
              maxLength={255}
            />
          </div>

          <div>
            <label className="block mb-2 text-sm font-medium text-gray-900 dark:text-white">
              Message *
            </label>
            <TipTapEditor
              content={body}
              onChange={setBody}
              placeholder="Write your update here…"
              minHeight="180px"
            />
            <p className="mt-1 text-xs text-gray-500">
              Text formatting and links are kept. Images and videos are removed, so link to them instead.
              You can send up to 5 messages per hour.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Recent updates for this course</h3>
            {loadingHistory ? (
              <Spinner size="sm" />
            ) : history.length === 0 ? (
              <p className="text-sm text-gray-500">{courseId ? 'Nothing sent yet.' : 'Choose a course to see past updates.'}</p>
            ) : (
              <ul className="divide-y divide-gray-200 dark:divide-gray-700 text-sm">
                {history.map((h) => {
                  const badge = STATUS_BADGE[h.status] || { color: 'gray', label: h.status };
                  return (
                    <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="text-gray-900 dark:text-white">{h.subject}</span>
                      <span className="flex items-center gap-3 text-gray-500">
                        {h.status !== 'sending' && <span>{h.recipient_count} delivered</span>}
                        <span>{new Date(h.sent_at || h.created_at).toLocaleString()}</span>
                        <Badge color={badge.color} size="sm">{badge.label}</Badge>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button color="green" disabled={!canSend} onClick={handleSend}>
          {sending ? 'Sending…' : 'Send to students'}
        </Button>
        <Button color="gray" onClick={onClose}>Close</Button>
      </Modal.Footer>
    </Modal>
  );
}
