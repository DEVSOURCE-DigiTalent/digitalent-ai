import { OwnerFilterSelect, type OwnerFilterOption } from '@/features/organization/components/OwnerFilterSelect';

// Lucian UX/UI Prompt #430 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#430
export function ReportSelect({ label, value, options, onChange, placeholder, disabled }: {
  label: string;
  value: string;
  options: OwnerFilterOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  return <div className="rs-select-field">
    <span>{label}</span>
    <OwnerFilterSelect label={label} value={value} options={options} onChange={onChange}
      valueLabel={value === '' ? placeholder : undefined} disabled={disabled || options.length === 0}
      className="rs-select-trigger" />
  </div>;
}
