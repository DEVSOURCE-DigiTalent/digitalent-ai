import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { PulseAuthSelect, type PulseAuthTone } from './PulseAuthSelect';
import {
  OTHER_INDUSTRY,
  TRIAL_INDUSTRIES,
  TRIAL_SIZES,
  type TrialCompany,
  type TrialCompanyErrors,
} from './trial-company';

const INDUSTRY_OPTIONS = TRIAL_INDUSTRIES.map((value) => ({
  value,
  label: value,
  dividerBefore: value === OTHER_INDUSTRY,
}));
const SIZE_OPTIONS = TRIAL_SIZES.map((value) => ({ value, label: `${value} nhân sự` }));

interface TrialCompanyFieldsProps {
  company: TrialCompany;
  errors: TrialCompanyErrors;
  onChange: (changes: Partial<TrialCompany>) => void;
  /** Put before each field id, for a page with other forms. */
  idPrefix?: string;
  firstInputRef?: Ref<HTMLInputElement>;
  tone?: PulseAuthTone;
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="pulse-auth-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <p role="alert" className="pulse-auth-inline-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** Step 1 of the enterprise trial sign-up, shared by the sign-up page and the landing page. */
export function TrialCompanyFields({
  company,
  errors,
  onChange,
  idPrefix = '',
  firstInputRef,
  tone = 'light',
}: TrialCompanyFieldsProps) {
  const input = (
    field: 'organizationName' | 'ownerName' | 'email' | 'customIndustry',
    label: string,
    attributes: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> },
  ) => (
    <Field id={idPrefix + field} label={label} error={errors[field]}>
      <input
        id={idPrefix + field}
        required
        maxLength={200}
        aria-invalid={errors[field] ? true : undefined}
        value={company[field]}
        onChange={(event) => onChange({ [field]: event.target.value })}
        {...attributes}
      />
    </Field>
  );

  return (
    <>
      {input('organizationName', 'Tên doanh nghiệp', {
        ref: firstInputRef,
        autoComplete: 'organization',
        placeholder: 'Công ty Sao Bắc',
      })}

      <div className="pulse-auth-fields-two">
        {input('ownerName', 'Người liên hệ', { autoComplete: 'name', placeholder: 'Họ và tên' })}
        {input('email', 'Email công việc', {
          type: 'email',
          autoComplete: 'email',
          placeholder: 'ten@doanhnghiep.vn',
        })}
      </div>

      <div className="pulse-auth-fields-two">
        <Field id={`${idPrefix}industry`} label="Ngành" error={errors.industry}>
          <PulseAuthSelect
            id={`${idPrefix}industry`}
            label="Ngành"
            placeholder="Chọn ngành"
            value={company.industry}
            invalid={Boolean(errors.industry)}
            tone={tone}
            options={INDUSTRY_OPTIONS}
            onChange={(industry) =>
              onChange(industry === OTHER_INDUSTRY ? { industry } : { industry, customIndustry: '' })
            }
          />
        </Field>
        <Field id={`${idPrefix}size`} label="Quy mô" error={errors.size}>
          <PulseAuthSelect
            id={`${idPrefix}size`}
            label="Quy mô"
            placeholder="Chọn quy mô"
            value={company.size}
            invalid={Boolean(errors.size)}
            tone={tone}
            options={SIZE_OPTIONS}
            onChange={(size) => onChange({ size })}
          />
        </Field>
      </div>

      {company.industry === OTHER_INDUSTRY &&
        input('customIndustry', 'Ngành nghề cụ thể', {
          maxLength: 60,
          placeholder: 'Nhập tên ngành nghề hoạt động',
        })}
    </>
  );
}
