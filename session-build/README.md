# Survival-only verified AuthMeVelocity integration (candidate)

This is a staging candidate. Source API uses AuthMeVelocity 4.3.0's read-only isLogged method; it never adds a logged-in player, changes AuthMe accounts or permissions, or bypasses login. Paper keeps its original local AuthMe policy unless the separate verified session integration is configured. The integration is bounded to the configured backend, same player connection, cryptographic challenge, 3-second verification window and disconnect reset. Unverifiable sessions fail closed. The short freshness window is not instantaneous revocation.

Before production: test private/staging Survival with modern Velocity forwarding and backend network restricted to the proxy. Verify failed sign-in, login, logout, server switch, direct connection rejection, revoked privileges, malformed or unsigned messages, disconnect, and both directions of relay. Never expose the session secret or reuse the payment/Discord bridge secret. Rotate previous exposed bridge secret separately. Do not install on Lobby. Do not modify SQLite.

Configuration is opt-in. The same distinct randomly generated 32-byte key and exact registered backend name must be set in the Velocity companion's and Optimus Survival's velocity-session.properties files. Keep require-authme: true. A local AuthMe installation keeps the original behavior. If either companion is absent or verification fails, access is denied.

The built candidate has no live integration tests yet. The Discord bot telemetry PR remains separate; no changes to checkout or payment code.

The configuration-bootstrap revision creates `plugins/optimus-session/velocity-session.properties` on Velocity and `plugins/Optimus/velocity-session.properties` on Survival when local AuthMe is absent. The template has an empty secret and does not activate verification. Existing files are never overwritten. Restart only after configuring both with the same new, private session key.
