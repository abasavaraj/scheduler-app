import Editor from '@monaco-editor/react';
import { Info, Link2 } from 'lucide-react';

const DATE_VARS = [
  // ── Watermark ──────────────────────────────────────────────────────────────
  {
    token: '{{WATERMARK}}',
    desc: 'Last success datetime (ISO) — advances after each run',
    highlight: true,
    isWatermark: true,
  },
  {
    token: '{{NOW}}',
    desc: 'Current trigger datetime (ISO) — use as "until" to pair with {{WATERMARK}}',
    highlight: true,
    isNow: true,
  },
  {
    token: '{{WATERMARK_DATE}}',
    desc: 'Last success date only (YYYY-MM-DD) — for APIs that don\'t accept datetimes',
    highlight: true,
  },
  // ── Calendar ───────────────────────────────────────────────────────────────
  { token: '{{TODAY}}',          desc: 'Current date (YYYY-MM-DD)' },
  { token: '{{YESTERDAY}}',      desc: 'Yesterday (YYYY-MM-DD)' },
  { token: '{{START_OF_MONTH}}', desc: 'First day of current month' },
  { token: '{{END_OF_MONTH}}',   desc: 'Last day of current month' },
  { token: '{{START_OF_WEEK}}',  desc: 'Monday of current week' },
  { token: '{{END_OF_WEEK}}',    desc: 'Sunday of current week' },
];

interface Props {
  value: string;
  onChange: (val: string) => void;
  error?: string;
  /** Current watermark datetime (ISO or datetime-local string) to preview */
  watermarkDate?: string | null;
}

export default function PayloadEditor({ value, onChange, error, watermarkDate }: Props) {
  function insertToken(token: string) {
    onChange(value ? value.replace(/}(\s*)$/, `${token}}$1`) : `"${token}"`);
  }

  const watermarkPreview = watermarkDate
    ? (() => { try { return new Date(watermarkDate).toISOString(); } catch { return watermarkDate; } })()
    : new Date(Date.now() - 86_400_000).toISOString();

  const nowPreview = new Date().toISOString();

  return (
    <div className="space-y-2">
      <div className="flex gap-3">
        {/* Editor */}
        <div className="flex-1">
          <div
            className={`rounded-md border overflow-hidden ${
              error ? 'border-red-400' : 'border-gray-300'
            }`}
          >
            <Editor
              height="220px"
              defaultLanguage="json"
              value={value}
              onChange={(v) => onChange(v ?? '')}
              theme="vs-light"
              options={{
                minimap: { enabled: false },
                fontSize: 13,
                lineNumbers: 'off',
                scrollBeyondLastLine: false,
                tabSize: 2,
                wordWrap: 'on',
                formatOnPaste: true,
              }}
            />
          </div>
          {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
        </div>

        {/* Variable helper */}
        <div className="w-60 shrink-0">
          <div className="border border-gray-200 rounded-md p-3 bg-gray-50">
            <p className="text-xs font-medium text-gray-600 flex items-center gap-1 mb-1">
              <Info className="w-3.5 h-3.5" /> Date Variables
            </p>

            {/* Gap-free hint */}
            <div className="mb-2 p-1.5 rounded bg-indigo-50 border border-indigo-100">
              <p className="text-[10px] text-indigo-600 font-medium flex items-center gap-1">
                <Link2 className="w-3 h-3 shrink-0" /> Gap-free pattern
              </p>
              <code className="text-[10px] text-indigo-700 font-mono block mt-0.5 leading-relaxed">
                "since": "{'{{WATERMARK}}'}"{'\n'}
                "until": "{'{{NOW}}'}"{' '}
              </code>
              <p className="text-[10px] text-indigo-500 mt-0.5">
                Each run's "until" = next run's "since"
              </p>
            </div>

            <div className="space-y-1.5">
              {DATE_VARS.map(({ token, desc, highlight, isWatermark, isNow }) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => insertToken(token)}
                  className="w-full text-left group"
                >
                  <span className={`font-mono text-xs px-1.5 py-0.5 rounded block transition-colors ${
                    highlight
                      ? 'text-indigo-700 bg-indigo-50 group-hover:bg-indigo-100'
                      : 'text-sky-700 bg-sky-50 group-hover:bg-sky-100'
                  }`}>
                    {token}
                  </span>
                  <span className="text-xs text-gray-400 block mt-0.5 pl-1 leading-tight">
                    {desc}
                    {isWatermark && (
                      <span className="block text-indigo-400 font-mono text-[10px] mt-0.5 truncate" title={watermarkPreview}>
                        → {watermarkPreview}
                      </span>
                    )}
                    {isNow && (
                      <span className="block text-indigo-400 font-mono text-[10px] mt-0.5 truncate" title={nowPreview}>
                        → {nowPreview}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
