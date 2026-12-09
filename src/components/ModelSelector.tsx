import type { EndpointInfo } from '../types';

interface ModelSelectorProps {
  models: EndpointInfo[];
  selectedVersion: string;
  onSelect: (version: string) => void;
  disabled: boolean;
}

export default function ModelSelector({ models, selectedVersion, onSelect, disabled }: ModelSelectorProps) {
  return (
    <div className="space-y-2" role="group" aria-label="Inference model">
      {models.map(model => {
        const selected = model.version === selectedVersion;
        const instances = model.num_endpoint_instances;
        const ready = model.endpoint_status === 'InService';
        const endpointStatus = ready && typeof instances === 'number'
          ? `${instances} running`
          : model.endpoint_status ?? 'Status unknown';
        const status = model.scaling_state ? `${endpointStatus} · ${model.scaling_state}` : endpointStatus;

        return (
          <button
            key={model.version}
            type="button"
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onSelect(model.version)}
            className={`w-full text-left p-3 rounded-lg border transition-all disabled:opacity-50 ${
              selected ? 'bg-emerald-900/20 border-emerald-500/50' : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700'
            }`}
          >
            <div className="flex flex-wrap gap-2 items-center justify-between">
              <span className="font-semibold text-white">
                {model.version}{model.is_default ? ' (default)' : ''}
              </span>
              <span className="text-xs text-zinc-400">{status}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
