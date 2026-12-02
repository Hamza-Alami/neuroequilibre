'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input, Select } from '@/components/ui/Field';
import { PERIOD_PRESETS, periodLabel, presetRange, type PeriodPreset } from '@/lib/periods';
import { todayKey } from '@/lib/time';

export interface ReportPeriod {
  from: string;
  to: string;
  valid: boolean;
  label: string;
}

/** Same period selector as the "Packs vendus" report: presets plus a custom range. */
export function usePeriodFilter() {
  const today = todayKey();
  const [preset, setPreset] = useState<PeriodPreset>('this_month');
  const [custom, setCustom] = useState(() => presetRange('this_month', today));
  const range = preset === 'custom' ? custom : presetRange(preset, today);
  const valid = Boolean(range.from && range.to && range.from <= range.to);
  const period: ReportPeriod = {
    from: range.from,
    to: range.to,
    valid,
    label: valid ? periodLabel(range.from, range.to) : '',
  };
  return { period, preset, setPreset, custom, setCustom };
}

export function PeriodCard({ filter }: { filter: ReturnType<typeof usePeriodFilter> }) {
  const { period, preset, setPreset, custom, setCustom } = filter;
  return (
    <Card className="mb-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end">
        <Field label="Période" className="md:w-56">
          <Select
            value={preset}
            onChange={(e) => {
              const next = e.target.value as PeriodPreset;
              if (next === 'custom') setCustom({ from: period.from, to: period.to });
              setPreset(next);
            }}
          >
            {PERIOD_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        {preset === 'custom' ? (
          <>
            <Field label="Du" className="md:w-44">
              <Input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            </Field>
            <Field label="Au" className="md:w-44">
              <Input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
            </Field>
          </>
        ) : (
          <p className="pb-2.5 text-[14px] text-ink-soft">{period.label}</p>
        )}
      </div>
      {!period.valid && <Alert tone="warning" className="mt-4">La date de fin doit être postérieure à la date de début.</Alert>}
    </Card>
  );
}
