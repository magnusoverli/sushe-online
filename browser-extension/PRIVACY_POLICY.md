# Privacy policy — SuShe Online RateYourMusic integration

Last updated: September 28, 2026.

## Data accessed and transmitted

On RateYourMusic pages, the extension reads album links and page content to identify albums and display list-membership badges. When adding an album from a listing, it may request that album's RYM detail page using the browser's applicable RYM credentials. It extracts album identity, taxonomy, release metadata, and supported platform links for transmission to your configured SuShe instance.

The extension requests your lists and album membership from that instance. On your instruction it adds an album and may update its source observation and country metadata. MusicBrainz searches go through the SuShe server. The server may use other metadata or artwork providers, such as Deezer; those server-side integrations depend on your instance's configuration. Notification artwork can be requested from the selected image's host.

The extension contains no developer analytics or advertising integration. Its popup and settings styles are local; they do not load external fonts. Your SuShe operator and external services control their own server logs and retention.

## Authentication and local storage

The extension stores a bearer access token, its expiry, your configured server URL, list metadata, last-used-list information, an album presence index, and cache/account bookkeeping in Chrome's local extension storage. A pending login's tab, the tab to return to afterwards, origin, and expiry are stored temporarily in Chrome session storage, along with the time of the last token renewal attempt. RYM detail observations are cached in the page's extension context.

Your website session is used on the SuShe authorization page to issue a token. Subsequent extension API requests explicitly omit website cookies and use that bearer token. The extension does not store your password. A bearer token is a credential and should be treated as confidential. When the token is within 30 days of expiry, the extension asks the configured instance to extend it; the token itself does not change.

Lists normally refresh after one minute and presence indexes after five minutes; visible pages also periodically validate badges. These intervals indicate freshness, not automatic deletion. Cached entries may remain during outages or while the extension is inactive. Logout, token expiry detected by the extension, or an account/server change clears account-specific credentials or caches as appropriate. Logout removes the local token but does not itself revoke it on the server. Configuration and the fact that the extension has previously authenticated may remain until uninstall or storage removal.

## Permissions

| Permission                | Purpose                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `activeTab`               | When you open the popup before connecting, read the current tab's address to suggest it.              |
| `contextMenus`            | Show album-add and list-selection actions on RYM.                                                     |
| `storage`                 | Store settings, authentication, and account caches.                                                   |
| `notifications`           | Report album-add outcomes and errors.                                                                 |
| `scripting`               | Run the authorization listener on your server, restore RYM page scripts, navigate a SuShe tab.        |
| RYM host access           | Read album content and display membership badges.                                                     |
| Your SuShe server (asked) | Asked for when you connect, for that server only. Localhost and 127.0.0.1 are asked for the same way. |

The extension asks for access to your SuShe server when you connect, and only for that server; installs of earlier versions keep the access they already granted. An authorization listener is registered for that server's `/extension/auth` page. The worker accepts token completion only from the pending top-level tab at the configured origin. Only while no instance is configured, opening the popup reads the active tab's address and requests that site's `/manifest.json` (without cookies) to recognise an open SuShe instance and suggest its address; nothing is stored unless you connect. The extension does not request the `cookies` permission.

## Your controls

Use extension Settings to change the instance or log out. When server-side revocation is needed, change your password on your SuShe instance: that revokes every issued extension token. Uninstalling the extension removes its local storage; this does not delete albums already saved to your server. Contact your SuShe instance administrator for server-side data questions, and use the project's issue tracker for extension issues without posting tokens or passwords.
