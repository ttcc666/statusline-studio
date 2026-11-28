import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ListFilter } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
} from '@/components/ui/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import type { ProviderModel } from '@/lib/tauri-bindings'

export function ModelPicker({
  models,
  label,
  onSelect,
}: {
  models: ProviderModel[]
  label: string
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t('providers.models.chooseFor', { field: label })}
        >
          <ListFilter />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[90vw] p-0">
        <Command>
          <CommandInput
            aria-label={t('providers.models.search')}
            placeholder={t('providers.models.search')}
          />
          <CommandList aria-label={label}>
            <CommandEmpty>{t('providers.models.noMatch')}</CommandEmpty>
            {models.map(model => (
              <CommandItem
                key={model.id}
                value={model.id}
                keywords={[model.name]}
                className="flex-col items-start"
                onSelect={() => {
                  onSelect(model.id)
                  setOpen(false)
                }}
              >
                <span className="break-all">{model.name}</span>
                {model.name !== model.id && (
                  <span className="break-all font-mono text-xs text-muted-foreground">
                    {model.id}
                  </span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
