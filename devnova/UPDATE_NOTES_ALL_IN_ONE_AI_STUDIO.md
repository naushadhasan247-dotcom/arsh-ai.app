# All-in-One AI Studio integration

Added a separate All-in-One AI Studio navigation section with Code & UI Builder (GrexLabs), Image Generator (Puter.js), and Video Generator (Puter.js). Existing project sections and features were retained.

## Provider caveats
- GrexLabs is called directly from the browser with `model: auto:free`, JSON content type, and no Authorization header. The provider must permit browser CORS for this to work; if not, a trusted server-side proxy is required.
- The existing Puter SDK script (`https://js.puter.com/v2/`) was already present in `index.html` and has been retained. Puter may require account consent/login or enforce quotas even without an API key.
- `puter.ai.txt2vid` is checked at runtime because availability depends on the current SDK/API access. If absent, the UI displays an actionable error instead of failing silently.
- Media download uses a blob download when CORS permits; otherwise it opens the media URL in a new tab.
