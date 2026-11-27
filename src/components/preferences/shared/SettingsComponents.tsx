import type { ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'

interface SettingsFieldProps {
  inputId: string
  label: string
  children: ReactNode
  description?: string
}

interface SettingsSectionProps {
  title: string
  children: ReactNode
}

export function SettingsField({
  inputId,
  label,
  children,
  description,
}: SettingsFieldProps) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={inputId} className="text-sm font-medium text-foreground">
        {label}
      </Label>
      {children}
      {description && (
        <p
          id={`${inputId}-description`}
          className="text-sm text-muted-foreground"
        >
          {description}
        </p>
      )}
    </div>
  )
}

export function SettingsSection({ title, children }: SettingsSectionProps) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-lg font-medium text-foreground">{title}</h3>
        <Separator className="mt-2" />
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </div>
  )
}
