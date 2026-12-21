# Optimus Survival telemetry candidate

This build intentionally changes only `optimus/Pulse.class` in the exact supplied 2.1.0 candidate JAR. The build verifies all other non-directory ZIP entries are byte-identical.

- Ping is sampled independently of MSPT; if no players report ping it remains absent.
- World counts are sampled normally at <=50 MSPT and at most once per minute at >50 through 65 MSPT. Severe lag skips world counters.
- Use the Discord bot telemetry stability patch for timestamped cached readings when the Paper sender omits optional fields during severe lag.
- The build does not modify auth, relay, announcement, payment, plugin descriptors or permissions. Internal plugin version remains the original value for binary compatibility. The filename is a telemetry candidate, not an authentication release.

AuthMeVelocity session compatibility is not implemented: the original Integrations and ServerCountdown Java sources were not in the repository, and the existing require-authme check remains enabled. Do not use this build expecting it to resolve authenticated-session errors. Test on a non-production Survival instance before replacing the installed plugin.
