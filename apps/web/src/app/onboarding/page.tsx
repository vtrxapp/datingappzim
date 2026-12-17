'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { computeAge, MIN_AGE, QUESTIONNAIRE, QuestionDefinition } from 'shared';
import { api, ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { AuthStatusScreen } from '@/components/AuthStatusScreen';

type AnswerMap = Record<string, unknown>;

const NAME_STEP = 'DISPLAY_NAME';

/** Latest birth date that still makes someone at least MIN_AGE today, so the
 * date picker itself can't be scrolled into an underage range. */
function maxDobForMinAge(): string {
  const now = new Date();
  return new Date(now.getFullYear() - MIN_AGE, now.getMonth(), now.getDate()).toISOString().slice(0, 10);
}

export default function OnboardingPage() {
  const { status, me, refresh } = useAuth();
  const router = useRouter();

  // Photo and hobbies are deliberately left out of onboarding to keep signup
  // short. They're collected afterwards from Settings, nudged by the
  // "complete your profile to respond" banner on Matches (see
  // ProfilesService.assertReadyToExpressInterest).
  const steps = useMemo(
    () => [
      NAME_STEP,
      ...QUESTIONNAIRE.filter((q) => (q.options?.length ?? 0) !== 1 && q.key !== 'HOBBIES').map((q) => q.key),
    ],
    [],
  );
  const [stepIndex, setStepIndex] = useState(0);
  const [displayName, setDisplayName] = useState('');
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status === 'signed_out') router.replace('/signup');
    if (status === 'signed_in' && me?.onboardingComplete) router.replace('/matches');
  }, [status, me, router]);

  if (status !== 'signed_in' || !me || me.onboardingComplete) {
    return <AuthStatusScreen />;
  }

  const currentKey = steps[stepIndex];
  const question = QUESTIONNAIRE.find((q) => q.key === currentKey);
  const isLastStep = stepIndex === steps.length - 1;

  function isCurrentStepValid(): boolean {
    if (currentKey === NAME_STEP) return displayName.trim().length > 0;
    if (!question) return false;
    const value = answers[question.key];
    if (question.key === 'DATE_OF_BIRTH') {
      return typeof value === 'string' && value !== '' && computeAge(new Date(value)) >= MIN_AGE;
    }
    if (!question.required) return true;
    if (question.type === 'MULTI_SELECT') return Array.isArray(value) && value.length > 0;
    if (question.type === 'RANGE') {
      const r = value as { min?: number; max?: number } | undefined;
      return typeof r?.min === 'number' && typeof r?.max === 'number' && r.min <= r.max;
    }
    return value !== undefined && value !== '';
  }

  async function goNext() {
    if (!isCurrentStepValid()) return;
    if (!isLastStep) {
      setStepIndex((i) => i + 1);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const fullAnswers: AnswerMap = { ...answers };
      for (const q of QUESTIONNAIRE) {
        if (q.options?.length === 1) fullAnswers[q.key] = q.options[0].value;
      }
      await api.post('/questionnaire/submit', { displayName: displayName.trim(), answers: fullAnswers });
      await refresh();
      router.replace('/matches');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your answers. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col p-6">
      <div className="mb-6 h-1.5 w-full overflow-hidden rounded-full bg-brand-100">
        <div
          className="h-full rounded-full bg-brand-500 transition-all"
          style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }}
        />
      </div>

      <div className="flex-1">
        {currentKey === NAME_STEP ? (
          <NameStep value={displayName} onChange={setDisplayName} />
        ) : question ? (
          <QuestionStep
            question={question}
            value={answers[question.key]}
            onChange={(value) => setAnswers((a) => ({ ...a, [question.key]: value }))}
          />
        ) : null}
      </div>

      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}

      <button
        onClick={goNext}
        disabled={!isCurrentStepValid() || submitting}
        className="w-full rounded-xl bg-brand-500 py-3 font-semibold text-white active:bg-brand-600 disabled:opacity-50"
      >
        {submitting ? 'Saving…' : isLastStep ? 'See my matches' : 'Next'}
      </button>
    </main>
  );
}

function NameStep({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold text-brand-700">What should we call you?</h1>
      <input
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={60}
        placeholder="Your first name"
        className="w-full rounded-lg border border-gray-300 px-4 py-3 text-lg focus:border-brand-400 focus:outline-none"
      />
    </div>
  );
}

function QuestionStep({
  question,
  value,
  onChange,
}: {
  question: QuestionDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold text-brand-700">{question.prompt}</h1>
      {question.helperText && <p className="text-sm text-gray-500">{question.helperText}</p>}

      {question.type === 'SINGLE_SELECT' && (
        <div className="space-y-2">
          {question.options?.map((opt) => (
            <button
              key={opt.value}
              onClick={() => onChange(opt.value)}
              className={`w-full rounded-lg border px-4 py-3 text-left ${
                value === opt.value ? 'border-brand-500 bg-brand-50 font-semibold' : 'border-gray-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {question.type === 'MULTI_SELECT' && (
        <div className="space-y-2">
          {question.options?.map((opt) => {
            const selected: string[] = Array.isArray(value) ? (value as string[]) : [];
            const isSelected = selected.includes(opt.value);
            return (
              <button
                key={opt.value}
                onClick={() => {
                  if (isSelected) {
                    onChange(selected.filter((v) => v !== opt.value));
                  } else if (!question.maxSelections || selected.length < question.maxSelections) {
                    onChange([...selected, opt.value]);
                  }
                }}
                className={`w-full rounded-lg border px-4 py-3 text-left ${
                  isSelected ? 'border-brand-500 bg-brand-50 font-semibold' : 'border-gray-300'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
          {question.maxSelections && (
            <p className="text-xs text-gray-400">Pick up to {question.maxSelections}</p>
          )}
        </div>
      )}

      {question.type === 'RANGE' && (
        <div className="flex items-center gap-3">
          <input
            type="number"
            min={question.min}
            max={question.max}
            value={(value as { min?: number })?.min ?? ''}
            onChange={(e) =>
              onChange({ ...(value as object), min: Number(e.target.value) })
            }
            placeholder="From"
            className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-brand-400 focus:outline-none"
          />
          <span className="text-gray-400">to</span>
          <input
            type="number"
            min={question.min}
            max={question.max}
            value={(value as { max?: number })?.max ?? ''}
            onChange={(e) =>
              onChange({ ...(value as object), max: Number(e.target.value) })
            }
            placeholder="To"
            className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-brand-400 focus:outline-none"
          />
        </div>
      )}

      {question.type === 'TEXT' && question.key === 'DATE_OF_BIRTH' && (
        <>
          <input
            type="date"
            value={(value as string) ?? ''}
            onChange={(e) => onChange(e.target.value)}
            max={maxDobForMinAge()}
            className="w-full rounded-lg border border-gray-300 px-4 py-3 focus:border-brand-400 focus:outline-none"
          />
          {typeof value === 'string' && value !== '' && computeAge(new Date(value)) < MIN_AGE && (
            <p className="text-sm text-red-600">You must be at least {MIN_AGE} to use this app.</p>
          )}
        </>
      )}
    </div>
  );
}
