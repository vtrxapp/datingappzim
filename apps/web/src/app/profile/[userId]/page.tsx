'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { MatchCandidateDto, ProfileReadinessDto, ProfileSummaryDto, ReportReason } from 'shared';
import { AuthGate } from '@/components/AuthGate';
import { Icon } from '@/components/Icon';
import { PhotoCarousel } from '@/components/PhotoCarousel';
import { api, ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'FAKE_PROFILE', label: 'Fake profile' },
  { value: 'INAPPROPRIATE_MESSAGES', label: 'Inappropriate messages' },
  { value: 'INAPPROPRIATE_PHOTOS', label: 'Inappropriate photos' },
  { value: 'HARASSMENT', label: 'Harassment' },
  { value: 'SCAM_OR_SOLICITATION', label: 'Scam or solicitation' },
  { value: 'UNDERAGE', label: 'Appears underage' },
  { value: 'OTHER', label: 'Other' },
];

export default function ProfilePage() {
  return (
    <AuthGate>
      <ProfileContent />
    </AuthGate>
  );
}

function ProfileContent() {
  const { userId } = useParams<{ userId: string }>();
  const router = useRouter();
  const { me } = useAuth();
  const isSelf = me?.userId === userId;
  const [profile, setProfile] = useState<ProfileSummaryDto | null>(null);
  const [readiness, setReadiness] = useState<ProfileReadinessDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('OTHER');
  const [reportDetails, setReportDetails] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [responding, setResponding] = useState(false);
  const currentMatchId = useRef<string | null>(null);
  currentMatchId.current = profile?.relationship?.matchId ?? null;

  useEffect(() => {
    api
      .get<ProfileSummaryDto>(`/profiles/${userId}`)
      .then(setProfile)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load this profile.'));
    api.get<ProfileReadinessDto>('/profiles/me/readiness').then(setReadiness);
  }, [userId]);

  async function submitReport() {
    try {
      await api.post('/reports', { reportedUserId: userId, reason: reportReason, details: reportDetails || undefined });
      setShowReport(false);
      setStatusMessage('Thanks, our team will review this.');
    } catch {
      setStatusMessage('Could not submit your report. Please try again.');
    }
  }

  async function respond(interested: boolean) {
    if (!profile?.relationship) return;
    const matchId = profile.relationship.matchId;
    setResponding(true);
    try {
      const updated = await api.post<MatchCandidateDto>(`/matching/${matchId}/interest`, {
        interested,
      });
      if (currentMatchId.current !== matchId) return;
      setProfile((prev) =>
        prev
          ? { ...prev, relationship: { matchId: updated.matchId, myStatus: updated.myStatus, isMutual: updated.isMutual } }
          : prev,
      );
      setStatusMessage(updated.isMutual ? "It's a match! Say hello in Chat." : interested ? "You're interested, waiting on them" : 'You passed');
    } catch (err) {
      setStatusMessage(err instanceof ApiError ? err.message : 'Could not save your response. Please try again.');
    } finally {
      setResponding(false);
    }
  }

  async function blockUser() {
    if (!confirm('Block this person? They will no longer be able to match or message you.')) return;
    try {
      await api.post('/blocks', { userId });
      setStatusMessage('Blocked.');
      router.back();
    } catch {
      setStatusMessage('Could not block this user. Please try again.');
    }
  }

  if (error) {
    return <p className="p-6 text-sm text-red-600">{error}</p>;
  }
  if (!profile) {
    return <p className="p-6 text-sm text-gray-500">Loading…</p>;
  }

  return (
    <main className="flex-1 pb-8">
      <button onClick={() => router.back()} className="flex items-center gap-1 p-4 text-sm text-brand-600">
        <Icon name="chevronLeft" size={16} /> Back
      </button>

      <div className="px-4">
        <div className="relative aspect-square overflow-hidden rounded-xl bg-brand-50">
          <PhotoCarousel photos={profile.photos} alt={profile.displayName} />
        </div>
      </div>

      <div className="space-y-3 p-4">
        {isSelf && (
          <p className="rounded-lg bg-brand-50 px-3 py-2 text-center text-sm font-semibold text-brand-700">
            This is how others see your profile
          </p>
        )}

        <div>
          <h1 className="text-xl font-bold">
            {profile.displayName}, {profile.age}
          </h1>
          <p className="text-gray-500">
            {profile.city}
            {profile.verificationStatus === 'VERIFIED' && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">
                <Icon name="check" size={11} /> Verified
              </span>
            )}
          </p>
        </div>

        {profile.bio && <p className="text-gray-700">{profile.bio}</p>}

        {profile.aboutAnswers.map((a) => (
          <div key={a.key}>
            <p className="text-xs font-semibold uppercase text-gray-400">{a.label}</p>
            <p className="text-gray-700">{a.value}</p>
          </div>
        ))}

        {statusMessage && <p className="text-sm text-brand-600">{statusMessage}</p>}

        {isSelf ? (
          <Link
            href="/settings"
            className="block w-full rounded-lg bg-brand-500 py-2 text-center text-sm font-semibold text-white"
          >
            Edit profile
          </Link>
        ) : profile.relationship?.myStatus === 'PENDING' && readiness && !readiness.ready ? (
          <Link
            href="/settings"
            className="flex items-center justify-center gap-1 rounded-lg border border-brand-200 bg-brand-50 py-2 text-center text-sm font-semibold text-brand-700"
          >
            Complete your profile to respond <Icon name="chevronRight" size={13} />
          </Link>
        ) : profile.relationship?.myStatus === 'PENDING' ? (
          <div className="flex gap-3 pt-4">
            <button
              onClick={() => respond(false)}
              disabled={responding}
              className="flex-1 rounded-lg border border-gray-300 py-2 text-sm font-semibold text-gray-600 disabled:opacity-50"
            >
              Pass
            </button>
            <button
              onClick={() => respond(true)}
              disabled={responding}
              className="flex-1 rounded-lg bg-brand-500 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              Interested
            </button>
          </div>
        ) : (
          <div className="flex gap-3 pt-4">
            <button onClick={() => setShowReport(true)} className="flex-1 rounded-lg border border-gray-300 py-2 text-sm text-gray-600">
              Report
            </button>
            <button onClick={blockUser} className="flex-1 rounded-lg border border-red-300 py-2 text-sm text-red-600">
              Block
            </button>
          </div>
        )}
      </div>

      {showReport && (
        <div className="fixed inset-0 z-20 flex items-end bg-black/40" onClick={() => setShowReport(false)}>
          <div className="w-full rounded-t-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-3 font-semibold">Report {profile.displayName}</h2>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value as ReportReason)}
              className="mb-3 w-full rounded-lg border border-gray-300 px-3 py-2"
            >
              {REPORT_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <textarea
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Any details that would help us review this (optional)"
              maxLength={1000}
              className="mb-3 w-full rounded-lg border border-gray-300 px-3 py-2"
              rows={3}
            />
            <button onClick={submitReport} className="w-full rounded-lg bg-brand-500 py-2 font-semibold text-white">
              Submit report
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
