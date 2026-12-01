"use client";

import { useId, useState } from "react";
import { Modal } from "@/components/ui/modal";
import type { IntakeQuestion } from "@/lib/ai/helper-output";

export interface IntakeAnswers {
  pairs: { question: string; answer: string }[];
}

/**
 * The planner's clarifying questions, asked before any expensive generation. Every question is optional;
 * "Skip" generates straight away and the questions are remembered so they are not asked again.
 * The parent gives it a new `key` for each set of questions, which resets the answers.
 */
export function IntakeDialog({
  questions,
  busy,
  onAnswer,
  onSkip,
  onClose,
}: {
  questions: IntakeQuestion[] | null;
  busy: boolean;
  onAnswer: (answers: IntakeAnswers) => void;
  onSkip: () => void;
  onClose: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const uid = useId();
  const open = Boolean(questions?.length);

  const list = questions ?? [];
  const answered = list.filter((q) => answers[q.id]?.trim()).length;
  const pairs = () => list.map((q) => ({ question: q.question, answer: (answers[q.id] ?? "").trim() }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!busy}
      testId="intake-dialog"
      title="A few quick questions first"
      description="Answers go into the brief so the plan fits what you have in mind. Answer any, all or none."
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" className="btn-quiet" onClick={onSkip} disabled={busy}>
            Skip and generate anyway
          </button>
          <button
            type="submit"
            form={`${uid}-form`}
            className="btn-primary"
            disabled={busy || answered === 0}
            title={answered === 0 ? "Answer at least one question, or skip" : undefined}
          >
            {busy ? "Saving…" : "Use my answers and generate"}
          </button>
        </div>
      }
    >
      <form
        id={`${uid}-form`}
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (answered > 0) onAnswer({ pairs: pairs() });
        }}
      >
        {list.map((q, i) => {
          const id = `${uid}-${q.id}`;
          const value = answers[q.id] ?? "";
          return (
            <div key={q.id} data-testid="intake-question">
              <label htmlFor={id} className="block text-[0.9375rem] font-semibold text-fg">
                <span className="mr-2 font-mono text-[0.75rem] text-brand-hi">{String(i + 1).padStart(2, "0")}</span>
                {q.question}
              </label>
              {q.why ? (
                <p id={`${id}-why`} className="mt-1 text-[0.8125rem] leading-relaxed text-muted">
                  {q.why}
                </p>
              ) : null}
              {q.suggestions.length ? (
                <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={`Suggested answers for question ${i + 1}`}>
                  {q.suggestions.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        className="filter-chip min-h-8 px-3 text-[0.78125rem]"
                        aria-pressed={value === s}
                        aria-current={value === s ? "true" : undefined}
                        onClick={() => setAnswers((a) => ({ ...a, [q.id]: a[q.id] === s ? "" : s }))}
                        disabled={busy}
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <textarea
                id={id}
                rows={2}
                maxLength={1000}
                className="field mt-2.5"
                placeholder="Your answer (optional)"
                aria-describedby={q.why ? `${id}-why` : undefined}
                value={value}
                disabled={busy}
                onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
              />
            </div>
          );
        })}
      </form>
    </Modal>
  );
}
