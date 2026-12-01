"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { addQuestion, addQuestionResult, deleteQuestion } from "@/app/(app)/seo/actions";
import { PlusIcon, TrashIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { formatShortDate } from "@/lib/format";
import { AI_ENGINES, type QuestionResultRow, type QuestionRow } from "@/lib/seo/press-data";

/**
 * Questions customers might ask an AI assistant, with results the team checks by hand and logs here.
 * The hub never queries any AI engine itself.
 */
export function TrackedQuestions({ questions, results, today }: { questions: QuestionRow[]; results: QuestionResultRow[]; today: string }) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  async function add(fd: FormData) {
    setPending(true);
    const r = await addQuestion(fd);
    setPending(false);
    if (r.error) return setError(r.error);
    setError(null);
    formRef.current?.reset();
    toast.success("Question saved");
    router.refresh();
  }

  return (
    <div data-testid="tracked-questions">
      <form ref={formRef} action={add} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="new-question" className="sr-only">
          A question customers might ask
        </label>
        <input id="new-question" name="question" className="field" maxLength={300} placeholder="e.g. best junior golf sets for a 10 year old" required />
        <button className="btn-secondary shrink-0" disabled={pending}>
          <PlusIcon size={15} />
          Track question
        </button>
      </form>
      {error ? (
        <p role="alert" className="mt-2 text-[0.8125rem] text-bad">
          {error}
        </p>
      ) : null}
      {questions.length ? (
        <ul className="mt-4 space-y-2">
          {questions.map((q) => (
            <Question key={q.id} q={q} results={results.filter((r) => r.question_id === q.id)} today={today} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-[0.8125rem] text-muted">No questions yet. Add the things shoppers ask before buying wedges, junior sets or gloves.</p>
      )}
    </div>
  );
}

function Question({ q, results, today }: { q: QuestionRow; results: QuestionResultRow[]; today: string }) {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const mentioned = results.filter((r) => r.mentioned).length;

  async function log(fd: FormData) {
    const r = await addQuestionResult(fd);
    if (r.error) return setError(r.error);
    setError(null);
    setOpen(false);
    toast.success("Result logged");
    router.refresh();
  }
  async function remove() {
    if (!window.confirm(`Stop tracking "${q.question}"? Its logged results are deleted too.`)) return;
    const r = await deleteQuestion(q.id);
    if (r.error) return toast.error(r.error);
    router.refresh();
  }

  return (
    <li className="card p-4" data-testid="question">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.9375rem] text-fg">{q.question}</p>
          <p className="mt-0.5 text-[0.75rem] text-muted">
            {results.length ? `HTG mentioned in ${mentioned} of ${results.length} checks` : "Not checked yet"}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            Log a result
          </button>
          <button type="button" className="btn-quiet btn-sm px-2" onClick={remove} aria-label={`Stop tracking ${q.question}`}>
            <TrashIcon size={15} />
          </button>
        </div>
      </div>
      {open ? (
        <form action={log} className="mt-3 grid gap-2 sm:grid-cols-[9rem_11rem_8rem_minmax(0,1fr)_auto] sm:items-end" data-testid="result-form">
          <input type="hidden" name="question_id" value={q.id} />
          <div>
            <label className="label" htmlFor={`d-${q.id}`}>
              Date
            </label>
            <input id={`d-${q.id}`} type="date" name="checked_on" defaultValue={today} className="field" required />
          </div>
          <div>
            <label className="label" htmlFor={`e-${q.id}`}>
              AI engine
            </label>
            <select id={`e-${q.id}`} name="engine" className="field">
              {AI_ENGINES.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`m-${q.id}`}>
              HTG mentioned?
            </label>
            <select id={`m-${q.id}`} name="mentioned" className="field">
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`n-${q.id}`}>
              Notes
            </label>
            <input id={`n-${q.id}`} name="notes" className="field" maxLength={1000} placeholder="Who was recommended instead?" />
          </div>
          <button className="btn-primary">Save</button>
          {error ? (
            <p role="alert" className="text-[0.8125rem] text-bad sm:col-span-5">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
      {results.length ? (
        <ul className="mt-3 divide-y divide-line border-t border-line text-[0.8125rem]">
          {results.slice(0, 6).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="w-20 text-muted tabular-nums">{formatShortDate(r.checked_on)}</span>
              <span className="text-fg-2">{r.engine}</span>
              <span className="chip" data-tone={r.mentioned ? "good" : "neutral"}>
                {r.mentioned ? "Mentioned" : "Not mentioned"}
              </span>
              {r.notes ? <span className="min-w-0 flex-1 truncate text-muted">{r.notes}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
