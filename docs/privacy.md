# PhotoSearch Privacy & Security Design

1. **EXIF / GPS Stripping on Ingest:** `sharp` strips all EXIF/GPS metadata before storing clean copies and thumbnails.
2. **Per-User Isolation (IDOR Protection):** Every `/photos` and `/search` query requires a valid JWT and filters strictly by `user_id`.
3. **Private Object Storage:** Originals and thumbnails are served only via short-lived signed URLs.
4. **Third-Party Vision API Disclosure:** Photos are sent to Gemini Vision for caption/tag generation; face recognition is explicitly out of scope.
