function WelcomeBlock() {
  return (
    <div className="text-center">
      <h1 className="text-2xl font-semibold text-slate-800">Welcome to SecureRAG!</h1>
      <p className="mx-auto mt-2 max-w-lg text-slate-600">
        Ask questions about your documents and get answers with checked citations. Each answer comes with a full trace of
        how it was found.
      </p>
    </div>
  )
}

export default WelcomeBlock
