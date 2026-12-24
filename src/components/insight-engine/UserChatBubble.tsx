function UserChatBubble({ content }: { content: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-[#385B7E] px-4 py-2.5 text-sm text-white">
        {content}
      </p>
    </div>
  )
}

export default UserChatBubble
