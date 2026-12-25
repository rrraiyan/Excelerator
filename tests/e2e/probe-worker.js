// Fetches the URL it is sent. 'no-cors' means only the content security policy can stop it.
self.onmessage = async ({ data }) => {
  try {
    await fetch(data, { mode: 'no-cors' })
    self.postMessage('fetched')
  } catch {
    self.postMessage('blocked')
  }
}
