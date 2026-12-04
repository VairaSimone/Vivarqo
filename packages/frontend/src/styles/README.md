# Global stylesheet modules

`styles.css` is the single Vite entrypoint. The numbered files are an ordered extraction of the previous global stylesheet, split at top-level rule boundaries.

**Keep the import order unchanged.** Later sections intentionally override earlier component and feature rules. This change establishes maintainable file boundaries while preserving selectors, declarations and cascade order. Future cleanup should move one feature at a time into its feature stylesheet, then remove superseded global rules with responsive regression coverage.
