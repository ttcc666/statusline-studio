import { StatuslineStudio } from '@/components/statusline/StatuslineStudio'

export function MainWindowContent() {
  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <StatuslineStudio />
    </div>
  )
}
