import type { ComponentPropsWithRef, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

/** Labelled text input. Font size is 16px so iOS does not zoom in. */
export function Field({ label, ...rest }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="ui-field">
      {label}
      <input {...rest} />
    </label>
  )
}

export function SelectField({
  label,
  children,
  ...rest
}: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="ui-field">
      {label}
      <select {...rest}>{children}</select>
    </label>
  )
}

/** Unlabelled text input for inline forms (label it with aria-label or placeholder). */
export function TextInput({ className, ...rest }: ComponentPropsWithRef<'input'>) {
  return <input className={['ui-input', className].filter(Boolean).join(' ')} {...rest} />
}

/** Labelled multi-line text (e.g. recipe steps, one per line). Grows with its content on iOS via rows. */
export function TextAreaField({ label, ...rest }: { label: string } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <label className="ui-field">
      {label}
      <textarea {...rest} />
    </label>
  )
}
