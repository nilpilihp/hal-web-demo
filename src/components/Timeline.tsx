import type { VlmAnnotation } from '../types';

interface TimelineProps {
  annotation: VlmAnnotation;
  onSeek?: (seconds: number) => void;
}

export default function Timeline({ annotation, onSeek }: TimelineProps) {
  const work = annotation.work ?? [];
  const elements = annotation.elements ?? [];

  const startTime = (seconds: number) => onSeek ? (
    <button type="button" onClick={() => onSeek(seconds)} className="text-emerald-300 underline">
      {seconds.toFixed(2)}
    </button>
  ) : seconds.toFixed(2);

  return (
    <section className="bg-zinc-900 p-6 rounded-2xl border border-zinc-800 space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Work and Elements</h2>
        <p className="text-sm text-zinc-400">This model returns time intervals without pose keypoints.</p>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {typeof annotation.frequency_hz === 'number' && (
          <div><dt className="text-zinc-400">Frequency</dt><dd>{annotation.frequency_hz.toFixed(2)} Hz</dd></div>
        )}
        {typeof annotation.duty_fraction === 'number' && (
          <div><dt className="text-zinc-400">Duty cycle</dt><dd>{(annotation.duty_fraction * 100).toFixed(1)}%</dd></div>
        )}
        {typeof annotation.action_starts === 'number' && (
          <div><dt className="text-zinc-400">Action starts</dt><dd>{annotation.action_starts}</dd></div>
        )}
      </dl>
      {work.length + elements.length > 0 ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-zinc-900 text-zinc-400">
              <tr>
                <th scope="col" className="py-2 pr-3">Type</th>
                <th scope="col" className="py-2 pr-3">Start (s)</th>
                <th scope="col" className="py-2 pr-3">End (s)</th>
                <th scope="col" className="py-2">Onset</th>
              </tr>
            </thead>
            <tbody>
              {work.map(([start, end], index) => (
                <tr key={`work-${index}`} className="border-t border-zinc-800">
                  <td className="py-2 pr-3">Work</td>
                  <td className="pr-3">{startTime(start)}</td>
                  <td className="pr-3">{end.toFixed(2)}</td>
                  <td>—</td>
                </tr>
              ))}
              {elements.map(([start, end, rule, onset], index) => (
                <tr key={`element-${index}`} className="border-t border-zinc-800">
                  <td className="py-2 pr-3">{rule}</td>
                  <td className="pr-3">{startTime(start)}</td>
                  <td className="pr-3">{end.toFixed(2)}</td>
                  <td>{onset.replace(/_/g, ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="text-sm text-zinc-400">No intervals reported.</p>}
      {annotation.notes && <p className="text-sm text-zinc-300 whitespace-pre-line">{annotation.notes}</p>}
    </section>
  );
}
