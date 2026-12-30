import { useRef, useState } from 'react';
import { BookOpen, Check, CreditCard, HelpCircle, KeyRound, Sparkles } from 'lucide-react';
import { showcase, type CaseId, type ShowcaseResult } from './createTrial';

const samples = [
  { id: 'payment', icon: CreditCard, topic: 'Billing', subject: 'Payment failed with E4021',
    body: 'The checkout declined my card. How can I finish the purchase?' },
  { id: 'signin', icon: KeyRound, topic: 'Account access', subject: 'I changed phones and cannot sign in',
    body: 'I lost access to my old device. How do I get a login code?' },
  { id: 'unknown', icon: HelpCircle, topic: 'General inquiry', subject: 'Does the office have bicycle parking?',
    body: 'I would like to cycle to my appointment tomorrow.' },
] as const;

const labels = {
  live: 'Generated now', cached: 'Saved AI draft', example: 'Prewritten example', insufficient: 'Insufficient evidence',
};

function Evidence({result}: {result: ShowcaseResult}) {
  return <section aria-label="Suggested reply" className="border-t border-gray-200 pt-6">
    <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-blue-800">
      <Sparkles size={16} aria-hidden="true" />{labels[result.mode]}
    </div>
    {result.mode === 'insufficient' ?
      <p className="text-sm leading-6 text-gray-700">The sample library has no verified fix for this question. An agent should check with the right team before replying.</p>
      : <>
        <p className="whitespace-pre-wrap leading-7 text-gray-900">{result.reply}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-gray-600">
          Sources
          {result.sourceIds.map(id => <a key={id} href={'#' + id} className="font-semibold text-blue-700 underline underline-offset-4">{id}</a>)}
        </div>
        <h3 className="mb-3 mt-7 flex items-center gap-2 font-semibold"><BookOpen size={17} aria-hidden="true" />Previous fixes</h3>
        {result.mode === 'example'
          ? <p className="mb-3 text-sm text-gray-600">This example uses selected fixes. No live answer is available.</p>
          : <p className="mb-3 text-sm text-gray-600">Search combines keywords and similar meanings, then prioritizes exact error codes. Only verified matches are shown.</p>}
        <ul className="divide-y divide-gray-200">
          {result.sources.map(source => <li key={source.id} id={source.id} tabIndex={-1} className="scroll-mt-5 py-3 text-sm target:bg-blue-50">
            <span className="text-xs font-medium text-blue-800">{source.id} · {source.reason}</span>
            <p className="my-1 font-semibold">{source.subject}</p>
            <p className="leading-6 text-gray-600">{source.body}</p>
          </li>)}
        </ul>
      </>}
  </section>;
}

function CaseDetail({sample}: {sample: typeof samples[number]}) {
  const [result, setResult] = useState<ShowcaseResult>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  async function showReply() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError('');
    setResult(undefined);
    try {
      const answer = await showcase(sample.id);
      if (answer.caseId !== sample.id) throw new Error('Please try this sample again.');
      setResult(answer);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The demo is unavailable. Please try again.');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <article className="min-w-0 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-8">
    <p className="text-xs font-bold uppercase tracking-wider text-gray-500">Sample ticket · {sample.topic}</p>
    <h2 className="mt-3 text-xl font-semibold tracking-tight">{sample.subject}</h2>
    <p className="mt-2 leading-7 text-gray-700">{sample.body}</p>
    <button type="button" onClick={showReply} disabled={pending}
      className="my-6 flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
      <Sparkles size={16} aria-hidden="true" />{pending ? 'Checking past fixes…' : 'Show suggested reply'}
    </button>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div aria-live="polite" aria-busy={pending}>
      {result && <Evidence result={result} />}
    </div>
  </article>;
}

export default function Showcase() {
  const [selected, select] = useState<CaseId>('payment');
  const sample = samples.find(item => item.id === selected)!;
  return <div className="mx-auto max-w-5xl px-4 py-7 text-gray-900 sm:px-6 sm:py-12">
    <h1 className="text-3xl font-semibold tracking-tight">AI reply demo</h1>
    <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-600">Choose a fictional case to see how past fixes inform a reply. Your workspace tickets stay private. Nothing is sent to a customer.</p>
    <div className="mt-7 grid items-start gap-5 md:grid-cols-[19rem_1fr]">
      <div role="group" aria-label="Sample cases" className="space-y-2">
        {samples.map(({id,icon: Icon,topic,subject}) => <button type="button" key={id} aria-pressed={selected === id}
          onClick={() => select(id)} className="flex w-full items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left hover:border-blue-400 aria-pressed:border-blue-600 aria-pressed:bg-blue-50">
          <Icon size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-blue-700" />
          <span className="flex-1 text-sm font-semibold"><span className="mb-1 block text-xs font-medium text-gray-600">{topic}</span>{subject}</span>
          {selected === id && <Check size={16} aria-hidden="true" className="shrink-0 text-blue-700" />}
        </button>)}
      </div>
      <CaseDetail key={sample.id} sample={sample} />
    </div>
  </div>;
}
