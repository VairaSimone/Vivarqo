-- Umami 3.5.1 PostgreSQL retention. Each statement is a separately
-- committed bounded batch. The caller repeats this file until all counts are zero.

WITH victims AS MATERIALIZED (
  SELECT we.event_id
  FROM public.website_event we
  LEFT JOIN public.session s ON s.session_id = we.session_id
  WHERE COALESCE(we.created_at, s.created_at, '-infinity'::timestamptz)
    < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY COALESCE(we.created_at, s.created_at, '-infinity'::timestamptz), we.event_id
  LIMIT :'batch_size'::integer
),
deleted_data AS (
  DELETE FROM public.event_data ed USING victims v
  WHERE ed.website_event_id = v.event_id RETURNING 1
),
deleted_events AS (
  DELETE FROM public.website_event we USING victims v
  WHERE we.event_id = v.event_id RETURNING 1
)
SELECT (SELECT count(*) FROM deleted_data) + (SELECT count(*) FROM deleted_events);

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid
  FROM public.event_data candidate
  WHERE COALESCE(candidate.created_at, '-infinity'::timestamptz)
      < now() - make_interval(days => :'retention_days'::integer)
    AND NOT EXISTS (
      SELECT 1 FROM public.website_event we
      WHERE we.event_id = candidate.website_event_id
    )
  ORDER BY candidate.created_at NULLS FIRST
  LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.event_data target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid
  FROM public.session_data candidate
  LEFT JOIN public.session s ON s.session_id = candidate.session_id
  WHERE COALESCE(candidate.created_at, s.created_at, '-infinity'::timestamptz)
      < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY COALESCE(candidate.created_at, s.created_at, '-infinity'::timestamptz)
  LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.session_data target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid
  FROM public.session_link candidate
  LEFT JOIN public.session s ON s.session_id = candidate.session_id
  WHERE COALESCE(candidate.created_at, s.created_at, '-infinity'::timestamptz)
      < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY COALESCE(candidate.created_at, s.created_at, '-infinity'::timestamptz)
  LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.session_link target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid
  FROM public.revenue candidate
  LEFT JOIN public.session s ON s.session_id = candidate.session_id
  WHERE COALESCE(candidate.created_at, s.created_at, '-infinity'::timestamptz)
      < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY COALESCE(candidate.created_at, s.created_at, '-infinity'::timestamptz)
  LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.revenue target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid FROM public.heatmap_event candidate
  WHERE candidate.created_at < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY candidate.created_at LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.heatmap_event target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid FROM public.session_replay candidate
  WHERE candidate.ended_at < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY candidate.ended_at LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.session_replay target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid
  FROM public.session_replay_saved candidate
  WHERE COALESCE(candidate.created_at, candidate.updated_at, '-infinity'::timestamptz)
        < now() - make_interval(days => :'retention_days'::integer)
     OR (
       NOT EXISTS (
         SELECT 1 FROM public.session_replay replay
         WHERE replay.website_id = candidate.website_id AND replay.visit_id = candidate.visit_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.website_event event
         WHERE event.website_id = candidate.website_id AND event.visit_id = candidate.visit_id
       )
     )
  ORDER BY COALESCE(candidate.created_at, candidate.updated_at, '-infinity'::timestamptz)
  LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.session_replay_saved target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid FROM public.error_event candidate
  WHERE candidate.received_at < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY candidate.received_at LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.error_event target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid
  FROM public.error_issue candidate
  WHERE candidate.created_at < now() - make_interval(days => :'retention_days'::integer)
    AND NOT EXISTS (
      SELECT 1 FROM public.error_event event
      WHERE event.website_id = candidate.website_id AND event.issue_id = candidate.issue_id
    )
  ORDER BY candidate.created_at LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.error_issue target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid FROM public.error_rate_limit candidate
  WHERE candidate.bucket < now() - make_interval(days => :'retention_days'::integer)
  ORDER BY candidate.bucket LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.error_rate_limit target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;

WITH victims AS MATERIALIZED (
  SELECT candidate.ctid
  FROM public.session candidate
  WHERE COALESCE(candidate.created_at, '-infinity'::timestamptz)
      < now() - make_interval(days => :'retention_days'::integer)
    AND NOT EXISTS (SELECT 1 FROM public.website_event e WHERE e.session_id = candidate.session_id)
    AND NOT EXISTS (SELECT 1 FROM public.session_data d WHERE d.session_id = candidate.session_id)
    AND NOT EXISTS (SELECT 1 FROM public.session_link l WHERE l.session_id = candidate.session_id)
    AND NOT EXISTS (SELECT 1 FROM public.revenue r WHERE r.session_id = candidate.session_id)
    AND NOT EXISTS (SELECT 1 FROM public.session_replay r WHERE r.session_id = candidate.session_id)
    AND NOT EXISTS (SELECT 1 FROM public.heatmap_event h WHERE h.session_id = candidate.session_id)
    AND NOT EXISTS (SELECT 1 FROM public.error_event e WHERE e.session_id = candidate.session_id)
  ORDER BY candidate.created_at NULLS FIRST
  LIMIT :'batch_size'::integer
),
deleted AS (
  DELETE FROM public.session target USING victims
  WHERE target.ctid = victims.ctid RETURNING 1
)
SELECT count(*) FROM deleted;
