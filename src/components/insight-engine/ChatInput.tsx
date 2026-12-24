import { SendHorizontal } from 'lucide-react'
import { useState } from 'react'
import IconButton from '../ui/IconButton'

type ChatInputProps = {
  disabled: boolean
  onSend: (question: string) => void
}

function ChatInput({ disabled, onSend }: ChatInputProps) {
  const [value, setValue] = useState('')
  const question = value.trim()

  const submit = () => {
    if (!question || disabled) return
    onSend(question)
    setValue('')
  }

  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <textarea
        rows={2}
        maxLength={2000}
        value={value}
        aria-label="Your question"
        placeholder="Type your question…"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          // isComposing: Enter confirms a candidate in Japanese or Chinese input, and must not send.
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            submit()
          }
        }}
        className="min-w-0 flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder-gray-500 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
      />
      <IconButton type="submit" label="Send" disabled={disabled || !question} className="bg-[#385B7E] text-white hover:bg-[#2d4a66] hover:text-white">
        <SendHorizontal className="h-4 w-4" aria-hidden />
      </IconButton>
    </form>
  )
}

export default ChatInput
