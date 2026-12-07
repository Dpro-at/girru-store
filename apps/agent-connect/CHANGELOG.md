# Agent Connect — changes

## 0.4.0

- Uses `agent-connect-dpro` 0.4.0.
- Voice notes: a voice note sent to Telegram (or to a Python channel whose adapter has its own voice send, such as WhatsApp) reaches Girru as audio and is answered with a voice note when Girru's voice is set up; otherwise the answer is text.
- Needs Girru 1.5.0 or later. Older Girru versions accept only library 0.2.0.
- Live-account voice delivery is not yet verified.

## 0.3.0

- Uses `agent-connect-dpro` 0.2.0 with its 33 messaging integrations, pinned in `package/runtime-packages.npm`.
