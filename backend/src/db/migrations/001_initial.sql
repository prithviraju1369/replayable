-- Replayable: the whole database, as one starting point.
-- Applied once by `npm run migrate -w @replayable/backend`; later changes go in new numbered files
-- (002_….sql and on), each applied once in order (src/db/migrate.js).

-- Function bodies refer to tables made further down.
SET check_function_bodies = false;

--
-- PostgreSQL database dump
--

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

--
-- Name: audit_events_refuse_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_events_refuse_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;

--
-- Name: default_org_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.default_org_id() RETURNS uuid
    LANGUAGE sql STABLE
    AS $$
  SELECT id FROM organizations WHERE slug = 'default' LIMIT 1
$$;

--
-- Name: access_invites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_invites (
    email character varying(254) NOT NULL,
    invited_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.actions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    sequence integer NOT NULL,
    action_type character varying(50) NOT NULL,
    url text,
    locator_type character varying(20),
    locator_value_1 text,
    locator_value_2 text,
    locator_value_3 text,
    locator_value_4 text,
    locator_value_5 text,
    locator_value_6 text,
    locator_value_7 text,
    input_type character varying(50),
    value text,
    visual_check_data jsonb,
    created_at timestamp with time zone DEFAULT now(),
    captured_at bigint,
    arrival_index integer,
    source_session_id uuid,
    source_action_id uuid,
    locator_edited_independently boolean DEFAULT false NOT NULL,
    warn_only boolean DEFAULT false NOT NULL,
    extra_headers jsonb,
    client_id character varying(64),
    frame_chain jsonb,
    click_point jsonb,
    only_if_shown boolean DEFAULT false NOT NULL,
    typed boolean DEFAULT false NOT NULL,
    code jsonb,
    known_fault jsonb,
    typed_over boolean DEFAULT false NOT NULL,
    turned_off boolean DEFAULT false NOT NULL
);

--
-- Name: agent_cloud_commands; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_cloud_commands (
    id bigint NOT NULL,
    run_id uuid NOT NULL,
    cmd jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    taken_at timestamp with time zone
);

--
-- Name: agent_cloud_commands_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.agent_cloud_commands_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: agent_cloud_commands_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.agent_cloud_commands_id_seq OWNED BY public.agent_cloud_commands.id;

--
-- Name: agent_cloud_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_cloud_events (
    run_id uuid NOT NULL,
    seq integer NOT NULL,
    type character varying(30) NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: agent_cloud_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_cloud_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    project_id uuid NOT NULL,
    instruction text NOT NULL,
    target_url text NOT NULL,
    variable_names text[] DEFAULT '{}'::text[] NOT NULL,
    variables_encrypted text,
    status character varying(12) DEFAULT 'queued'::character varying NOT NULL,
    ended character varying(12),
    worker character varying(120),
    seq integer DEFAULT 0 NOT NULL,
    last_shot jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    claimed_at timestamp with time zone,
    last_seen_at timestamp with time zone,
    ended_at timestamp with time zone,
    cleared_at timestamp with time zone,
    session_id uuid,
    agent_run_id uuid
);

--
-- Name: agent_cloud_shots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_cloud_shots (
    run_id uuid NOT NULL,
    step integer NOT NULL,
    shot jsonb NOT NULL
);

--
-- Name: analytics_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.analytics_events (
    id bigint NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    source character varying(12) NOT NULL,
    name character varying(40) NOT NULL,
    visitor_id character varying(24),
    user_id uuid,
    org_id uuid,
    path character varying(160),
    referrer character varying(120),
    utm_source character varying(60),
    utm_medium character varying(60),
    utm_campaign character varying(60),
    browser character varying(20),
    os character varying(20),
    screen character varying(4),
    props jsonb DEFAULT '{}'::jsonb NOT NULL
);

--
-- Name: analytics_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.analytics_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: analytics_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.analytics_events_id_seq OWNED BY public.analytics_events.id;

--
-- Name: api_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    name character varying(255) NOT NULL,
    kind character varying(20) NOT NULL,
    prefix character varying(16) NOT NULL,
    token_hash text NOT NULL,
    scopes text[] DEFAULT '{}'::text[] NOT NULL,
    created_by uuid,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: audit_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_events (
    id bigint NOT NULL,
    org_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_type character varying(20) NOT NULL,
    actor_user_id uuid,
    actor_email character varying(320),
    actor_label character varying(200),
    actor_kind character varying(20),
    action character varying(80) NOT NULL,
    target_type character varying(40),
    target_id character varying(80),
    target_name character varying(300),
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    ip character varying(64)
);

--
-- Name: audit_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: audit_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_events_id_seq OWNED BY public.audit_events.id;

--
-- Name: auth_handoffs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auth_handoffs (
    code character varying(16) NOT NULL,
    secret_hash text NOT NULL,
    client character varying(20) NOT NULL,
    label text,
    status character varying(12) DEFAULT 'pending'::character varying NOT NULL,
    token_enc text,
    user_id uuid,
    org_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    claimed_at timestamp with time zone
);

--
-- Name: code_imports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.code_imports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    project_id uuid NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source jsonb DEFAULT '{}'::jsonb NOT NULL,
    parts jsonb DEFAULT '{}'::jsonb NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb NOT NULL
);

--
-- Name: dataset_rows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dataset_rows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    dataset_id uuid NOT NULL,
    identifier character varying(200) NOT NULL,
    username character varying(500),
    password_encrypted text,
    extra_data jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now()
);

--
-- Name: datasets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.datasets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(200) NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    org_id uuid DEFAULT public.default_org_id() NOT NULL,
    columns jsonb
);

--
-- Name: dynamic_placeholders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dynamic_placeholders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    description text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    next_value bigint
);

--
-- Name: email_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_outbox (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    to_email character varying(255) NOT NULL,
    kind character varying(30) NOT NULL,
    subject text NOT NULL,
    body_text text,
    provider character varying(20) NOT NULL,
    status character varying(20) DEFAULT 'sent'::character varying NOT NULL,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_id character varying(80),
    delivery character varying(20),
    delivery_seen_at timestamp with time zone
);

--
-- Name: email_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind character varying(20) NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT email_tokens_kind_check CHECK (((kind)::text = ANY ((ARRAY['verify'::character varying, 'reset'::character varying])::text[])))
);

--
-- Name: environment_variables; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.environment_variables (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    environment_id uuid NOT NULL,
    key text NOT NULL,
    value_plain text,
    value_encrypted text,
    is_secret boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);

--
-- Name: environments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.environments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    org_id uuid DEFAULT public.default_org_id() NOT NULL
);

--
-- Name: invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    email character varying(255) NOT NULL,
    role character varying(20) DEFAULT 'member'::character varying NOT NULL,
    token_hash text NOT NULL,
    invited_by uuid,
    expires_at timestamp with time zone NOT NULL,
    accepted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    mailed_only_at timestamp with time zone
);

--
-- Name: jira_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jira_attempts (
    state_hash character varying(64) NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    choose_enc text
);

--
-- Name: jira_bug_forms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jira_bug_forms (
    form_id uuid NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    issue_key character varying(40),
    state character varying(10) DEFAULT 'making'::character varying NOT NULL,
    space character varying(20),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    session_id uuid,
    cloud_id uuid,
    CONSTRAINT jira_bug_forms_state_check CHECK (((state)::text = ANY ((ARRAY['making'::character varying, 'unsure'::character varying, 'made'::character varying])::text[])))
);

--
-- Name: jira_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jira_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    cloud_id uuid NOT NULL,
    access_enc text NOT NULL,
    refresh_enc text NOT NULL,
    access_expires_at timestamp with time zone NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    refreshing_until timestamp with time zone,
    ended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: jira_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jira_lines (
    org_id uuid NOT NULL,
    story_key character varying(40) NOT NULL,
    sent text,
    sent_at timestamp with time zone,
    tried text,
    failed character varying(40),
    failed_at timestamp with time zone,
    final boolean DEFAULT false NOT NULL,
    kind character varying(10) DEFAULT 'story'::character varying NOT NULL,
    CONSTRAINT jira_lines_kind_check CHECK (((kind)::text = ANY ((ARRAY['story'::character varying, 'case'::character varying])::text[])))
);

--
-- Name: jira_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jira_points (
    share uuid NOT NULL,
    hour timestamp with time zone NOT NULL,
    points integer NOT NULL
);

--
-- Name: jira_sites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jira_sites (
    org_id uuid NOT NULL,
    cloud_id uuid NOT NULL,
    url character varying(300) NOT NULL,
    name character varying(200) NOT NULL,
    chosen_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    lines_by uuid,
    lines_spaces text[] DEFAULT '{}'::text[] NOT NULL,
    lines_checked_at timestamp with time zone,
    lines_due_at timestamp with time zone,
    lines_lock_until timestamp with time zone,
    lines_stopped character varying(40),
    bugs_checked_at timestamp with time zone,
    autobugs_by uuid,
    autobugs_space character varying(20),
    autobugs_type character varying(20),
    autobugs_type_name character varying(120),
    autobugs_since timestamp with time zone,
    autobugs_round_until timestamp with time zone,
    autobugs_round uuid,
    autobugs_checked_at timestamp with time zone,
    autobugs_stopped character varying(40)
);

--
-- Name: jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    run_id uuid NOT NULL,
    kind_required character varying(20) DEFAULT 'any'::character varying NOT NULL,
    status character varying(20) DEFAULT 'queued'::character varying NOT NULL,
    payload jsonb NOT NULL,
    worker_id uuid,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 2 NOT NULL,
    leased_at timestamp with time zone,
    lease_expires_at timestamp with time zone,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    requested_by uuid,
    own_only boolean DEFAULT false NOT NULL,
    from_worker_id uuid,
    from_computer text,
    from_hold_until timestamp with time zone,
    retries smallint DEFAULT 0 NOT NULL,
    CONSTRAINT jobs_retries_check CHECK (((retries >= 0) AND (retries <= 3)))
);

--
-- Name: memberships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.memberships (
    org_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(20) DEFAULT 'member'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sso_subject text,
    sso_last_login_at timestamp with time zone
);

--
-- Name: oauth_clients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_clients (
    client_id character varying(80) NOT NULL,
    name character varying(120) NOT NULL,
    redirect_uris jsonb NOT NULL,
    client_uri text,
    secret_hash character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: oauth_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_codes (
    code_hash character varying(64) NOT NULL,
    client_id character varying(80) NOT NULL,
    user_id uuid NOT NULL,
    org_id uuid NOT NULL,
    redirect_uri text NOT NULL,
    code_challenge character varying(128) NOT NULL,
    scope character varying(200) DEFAULT 'mcp'::character varying NOT NULL,
    grant_id uuid,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: oauth_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_grants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_id character varying(80) NOT NULL,
    user_id uuid NOT NULL,
    org_id uuid NOT NULL,
    scope character varying(200) DEFAULT 'mcp'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone
);

--
-- Name: oauth_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oauth_tokens (
    token_hash character varying(64) NOT NULL,
    grant_id uuid NOT NULL,
    kind character varying(10) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    parent_hash character varying(64),
    CONSTRAINT oauth_tokens_kind_check CHECK (((kind)::text = ANY ((ARRAY['access'::character varying, 'refresh'::character varying])::text[])))
);

--
-- Name: organizations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.organizations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(255) NOT NULL,
    slug character varying(80) NOT NULL,
    stripe_customer_id character varying(100),
    settings jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stripe_subscription_id character varying(100)
);

--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(255) NOT NULL,
    description text,
    figma_file_key character varying(255),
    figma_token character varying(500),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    org_id uuid DEFAULT public.default_org_id() NOT NULL,
    request_headers_encrypted text,
    figma_token_encrypted text,
    figma_token_last4 text,
    figma_token_saved_at timestamp with time zone
);

--
-- Name: reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    functional_pass_rate numeric(5,2),
    visual_match_score numeric(5,2),
    total_steps integer,
    passed_steps integer,
    failed_steps integer,
    visual_checks_count integer,
    summary jsonb,
    created_at timestamp with time zone DEFAULT now()
);

--
-- Name: run_ai_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_ai_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    org_id uuid NOT NULL,
    user_id uuid,
    role character varying(10) NOT NULL,
    content text NOT NULL,
    prompt_tokens integer DEFAULT 0 NOT NULL,
    completion_tokens integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: run_ai_summaries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_ai_summaries (
    run_id uuid NOT NULL,
    org_id uuid NOT NULL,
    status character varying(12) DEFAULT 'queued'::character varying NOT NULL,
    reason character varying(40),
    outcome character varying(10),
    category character varying(24),
    headline text,
    summary jsonb,
    signature character varying(64),
    reused_from uuid,
    model character varying(80),
    prompt_tokens integer DEFAULT 0 NOT NULL,
    completion_tokens integer DEFAULT 0 NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    requested_by uuid,
    feedback smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: run_batch_skips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_batch_skips (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_id uuid NOT NULL,
    session_id uuid NOT NULL,
    session_title text NOT NULL,
    project_name text NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: run_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tag text,
    environment_name text NOT NULL,
    status character varying(20) DEFAULT 'running'::character varying NOT NULL,
    triggered_by character varying(100),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    project_ids uuid[],
    story text,
    org_id uuid DEFAULT public.default_org_id() NOT NULL,
    device_profile character varying(40) DEFAULT 'desktop'::character varying NOT NULL,
    github_repo text,
    github_sha text,
    github_ref text,
    github_run_url text,
    ai_analysis boolean,
    failure_reason text,
    jira_scope jsonb,
    zephyr jsonb,
    jira_bugs jsonb,
    jira_bugs_stopped character varying(30)
);

--
-- Name: run_look_offers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_look_offers (
    run_id uuid NOT NULL,
    sequence integer NOT NULL,
    action_id uuid,
    device text NOT NULL,
    engine text NOT NULL,
    platform text NOT NULL,
    headed boolean DEFAULT false NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    bytes integer NOT NULL,
    image bytea NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    whole boolean DEFAULT false NOT NULL
);

--
-- Name: run_network_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_network_logs (
    run_id uuid NOT NULL,
    log jsonb,
    entry_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    storage_key text,
    bytes integer,
    stored_bytes bigint
);

--
-- Name: run_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    action_id uuid,
    sequence integer NOT NULL,
    status character varying(20) NOT NULL,
    screenshot_path text,
    error_message text,
    selector_used text,
    visual_comparison jsonb,
    execution_time_ms integer,
    created_at timestamp with time zone DEFAULT now(),
    executed_url text,
    screenshot_storage character varying(10) DEFAULT 'runner'::character varying NOT NULL,
    screenshot_url text,
    locator_log jsonb,
    action_snapshot jsonb,
    job_attempt integer,
    page_url text
);

--
-- Name: run_storage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.run_storage (
    run_id uuid NOT NULL,
    org_id uuid NOT NULL,
    screenshot_bytes bigint DEFAULT 0 NOT NULL,
    network_log_bytes bigint DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT run_storage_network_log_bytes_check CHECK ((network_log_bytes >= 0)),
    CONSTRAINT run_storage_screenshot_bytes_check CHECK ((screenshot_bytes >= 0))
);

--
-- Name: runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    status character varying(20) DEFAULT 'queued'::character varying NOT NULL,
    triggered_by character varying(100),
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    environment_id uuid,
    dataset_row_id uuid,
    batch_id uuid,
    worker_id uuid,
    execution character varying(20),
    device_profile character varying(40) DEFAULT 'desktop'::character varying NOT NULL,
    grid jsonb,
    matrix_id uuid,
    expected_steps integer,
    failure_reason text,
    label character varying(200),
    viewport jsonb,
    rerouted jsonb,
    retried jsonb,
    steps jsonb,
    steps_hash character varying(64),
    environment_name text,
    zephyr_execution character varying(40),
    autobug character varying(60),
    autobug_at timestamp with time zone,
    autobug_cause character varying(24),
    zephyr_execution_id bigint,
    zephyr_key_id character varying(16),
    made jsonb,
    expected_failure jsonb,
    started_by uuid
);

--
-- Name: schedule_jira_bugs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedule_jira_bugs (
    session_id uuid NOT NULL,
    user_id uuid NOT NULL,
    org_id uuid NOT NULL,
    ask jsonb NOT NULL,
    stopped character varying(30),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: session_lineage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.session_lineage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    child_session_id uuid NOT NULL,
    operation character varying(10) NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT session_lineage_operation_check CHECK (((operation)::text = ANY ((ARRAY['split'::character varying, 'merge'::character varying, 'copy'::character varying])::text[])))
);

--
-- Name: session_lineage_parents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.session_lineage_parents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    lineage_id uuid NOT NULL,
    parent_session_id uuid NOT NULL,
    "position" integer NOT NULL,
    seq_from integer NOT NULL,
    seq_to integer NOT NULL,
    action_count integer NOT NULL,
    source_action_ids uuid[]
);

--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    title character varying(255) NOT NULL,
    status character varying(20) DEFAULT 'recording'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    completed_at timestamp with time zone,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    default_environment_id uuid,
    dataset_row_id uuid,
    secrets_encrypted jsonb DEFAULT '{}'::jsonb NOT NULL,
    ai_analysis character varying(10),
    ai_coverage jsonb,
    viewport jsonb,
    created_by uuid,
    retries smallint DEFAULT 0 NOT NULL,
    code_import_id uuid,
    code_key text,
    code jsonb,
    test_case_key character varying(60),
    fail_when jsonb,
    CONSTRAINT sessions_retries_check CHECK (((retries >= 0) AND (retries <= 3)))
);

--
-- Name: sso_configs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sso_configs (
    org_id uuid NOT NULL,
    issuer text NOT NULL,
    client_id text NOT NULL,
    client_secret_enc text NOT NULL,
    client_secret_last4 text,
    require_sso boolean DEFAULT false NOT NULL,
    config_changed_at timestamp with time zone DEFAULT now() NOT NULL,
    last_test_at timestamp with time zone,
    last_test_ok boolean,
    last_test_error text,
    last_test_email text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: sso_domains; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sso_domains (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    domain text NOT NULL,
    challenge text NOT NULL,
    verified_at timestamp with time zone,
    last_checked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: sso_states; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sso_states (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    state_hash text NOT NULL,
    browser_hash text NOT NULL,
    org_id uuid NOT NULL,
    purpose text DEFAULT 'login'::text NOT NULL,
    nonce text NOT NULL,
    code_verifier text NOT NULL,
    issuer text NOT NULL,
    client_id text NOT NULL,
    page_challenge text,
    return_to text,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    result_code_hash text,
    result_user_id uuid,
    result_expires_at timestamp with time zone,
    result_used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sso_states_purpose_check CHECK ((purpose = ANY (ARRAY['login'::text, 'test'::text])))
);

--
-- Name: staff_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_members (
    email character varying(255) NOT NULL,
    added_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

--
-- Name: step_looks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.step_looks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    action_id uuid NOT NULL,
    device text DEFAULT 'desktop'::text NOT NULL,
    engine text DEFAULT 'chromium'::text NOT NULL,
    platform text DEFAULT 'linux'::text NOT NULL,
    headed boolean DEFAULT false NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    bytes integer NOT NULL,
    image bytea NOT NULL,
    from_run_id uuid,
    accepted_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    whole boolean DEFAULT false NOT NULL
);

--
-- Name: support_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.support_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid,
    user_email text,
    subject text NOT NULL,
    message text NOT NULL,
    page_url text,
    status character varying(20) DEFAULT 'open'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    notified_at timestamp with time zone
);

--
-- Name: test_bugs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.test_bugs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    session_id uuid NOT NULL,
    run_id uuid,
    bug_key character varying(60) NOT NULL,
    status character varying(10) DEFAULT 'open'::character varying NOT NULL,
    found jsonb,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    jira_checked_at timestamp with time zone,
    closed_by_jira boolean DEFAULT false NOT NULL,
    jira_done boolean,
    rerun_run_id uuid,
    rerun_note character varying(40),
    rerun_done_at timestamp with time zone,
    rerun_at timestamp with time zone,
    issue_id bigint,
    issue_site character varying(64),
    CONSTRAINT test_bugs_status_check CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'closed'::character varying])::text[])))
);

--
-- Name: usage_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usage_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid NOT NULL,
    kind character varying(40) NOT NULL,
    quantity numeric(14,3) NOT NULL,
    run_id uuid,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    reported_at timestamp with time zone
);

--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(255) NOT NULL,
    name character varying(255),
    password_hash text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_login_at timestamp with time zone,
    email_verified_at timestamp with time zone,
    sessions_valid_after timestamp with time zone,
    access_status character varying(10) DEFAULT 'pending'::character varying NOT NULL,
    access_note text,
    access_asked_at timestamp with time zone,
    access_decided_at timestamp with time zone,
    access_decided_by uuid,
    CONSTRAINT users_access_status_check CHECK (((access_status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'declined'::character varying])::text[])))
);

--
-- Name: workers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    org_id uuid,
    api_key_id uuid,
    kind character varying(20) NOT NULL,
    name character varying(255) NOT NULL,
    hostname character varying(255),
    version character varying(50),
    capabilities jsonb DEFAULT '{}'::jsonb NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    public_address character varying(64),
    user_id uuid,
    shared boolean DEFAULT true NOT NULL,
    keep_screenshots_local boolean DEFAULT false NOT NULL
);

--
-- Name: zephyr_bug_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zephyr_bug_links (
    org_id uuid NOT NULL,
    key_id character varying(16) NOT NULL,
    execution_id bigint NOT NULL,
    issue_id bigint NOT NULL,
    state character varying(10) DEFAULT 'sending'::character varying NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT zephyr_bug_links_state_check CHECK (((state)::text = ANY ((ARRAY['sending'::character varying, 'unsure'::character varying, 'linked'::character varying, 'refused'::character varying])::text[])))
);

--
-- Name: zephyr_cycles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zephyr_cycles (
    org_id uuid NOT NULL,
    key_id character varying(16) NOT NULL,
    project character varying(20) NOT NULL,
    day date NOT NULL,
    cycle character varying(40) NOT NULL
);

--
-- Name: zephyr_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.zephyr_settings (
    org_id uuid NOT NULL,
    region character varying(4) NOT NULL,
    token_enc text NOT NULL,
    set_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    stopped character varying(40),
    sent_at timestamp with time zone,
    projects text[] DEFAULT '{}'::text[] NOT NULL,
    singles_lock_until timestamp with time zone,
    CONSTRAINT zephyr_settings_region_check CHECK (((region)::text = ANY ((ARRAY['us'::character varying, 'eu'::character varying, 'au'::character varying, 'de'::character varying])::text[])))
);

--
-- Name: agent_cloud_commands id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_commands ALTER COLUMN id SET DEFAULT nextval('public.agent_cloud_commands_id_seq'::regclass);

--
-- Name: analytics_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events ALTER COLUMN id SET DEFAULT nextval('public.analytics_events_id_seq'::regclass);

--
-- Name: audit_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_events ALTER COLUMN id SET DEFAULT nextval('public.audit_events_id_seq'::regclass);

--
-- Name: access_invites access_invites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_invites
    ADD CONSTRAINT access_invites_pkey PRIMARY KEY (email);

--
-- Name: actions actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.actions
    ADD CONSTRAINT actions_pkey PRIMARY KEY (id);

--
-- Name: agent_cloud_commands agent_cloud_commands_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_commands
    ADD CONSTRAINT agent_cloud_commands_pkey PRIMARY KEY (id);

--
-- Name: agent_cloud_events agent_cloud_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_events
    ADD CONSTRAINT agent_cloud_events_pkey PRIMARY KEY (run_id, seq);

--
-- Name: agent_cloud_runs agent_cloud_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_runs
    ADD CONSTRAINT agent_cloud_runs_pkey PRIMARY KEY (id);

--
-- Name: agent_cloud_shots agent_cloud_shots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_shots
    ADD CONSTRAINT agent_cloud_shots_pkey PRIMARY KEY (run_id, step);

--
-- Name: analytics_events analytics_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT analytics_events_pkey PRIMARY KEY (id);

--
-- Name: api_keys api_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_pkey PRIMARY KEY (id);

--
-- Name: api_keys api_keys_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_token_hash_key UNIQUE (token_hash);

--
-- Name: audit_events audit_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_events
    ADD CONSTRAINT audit_events_pkey PRIMARY KEY (id);

--
-- Name: auth_handoffs auth_handoffs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_handoffs
    ADD CONSTRAINT auth_handoffs_pkey PRIMARY KEY (code);

--
-- Name: code_imports code_imports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.code_imports
    ADD CONSTRAINT code_imports_pkey PRIMARY KEY (id);

--
-- Name: code_imports code_imports_project_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.code_imports
    ADD CONSTRAINT code_imports_project_id_key UNIQUE (project_id);

--
-- Name: dataset_rows dataset_rows_dataset_id_identifier_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dataset_rows
    ADD CONSTRAINT dataset_rows_dataset_id_identifier_key UNIQUE (dataset_id, identifier);

--
-- Name: dataset_rows dataset_rows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dataset_rows
    ADD CONSTRAINT dataset_rows_pkey PRIMARY KEY (id);

--
-- Name: datasets datasets_org_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.datasets
    ADD CONSTRAINT datasets_org_name_key UNIQUE (org_id, name);

--
-- Name: datasets datasets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.datasets
    ADD CONSTRAINT datasets_pkey PRIMARY KEY (id);

--
-- Name: dynamic_placeholders dynamic_placeholders_org_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dynamic_placeholders
    ADD CONSTRAINT dynamic_placeholders_org_id_name_key UNIQUE (org_id, name);

--
-- Name: dynamic_placeholders dynamic_placeholders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dynamic_placeholders
    ADD CONSTRAINT dynamic_placeholders_pkey PRIMARY KEY (id);

--
-- Name: email_outbox email_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_outbox
    ADD CONSTRAINT email_outbox_pkey PRIMARY KEY (id);

--
-- Name: email_tokens email_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_tokens
    ADD CONSTRAINT email_tokens_pkey PRIMARY KEY (id);

--
-- Name: email_tokens email_tokens_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_tokens
    ADD CONSTRAINT email_tokens_token_hash_key UNIQUE (token_hash);

--
-- Name: environment_variables environment_variables_environment_id_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.environment_variables
    ADD CONSTRAINT environment_variables_environment_id_key_key UNIQUE (environment_id, key);

--
-- Name: environment_variables environment_variables_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.environment_variables
    ADD CONSTRAINT environment_variables_pkey PRIMARY KEY (id);

--
-- Name: environments environments_org_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.environments
    ADD CONSTRAINT environments_org_name_key UNIQUE (org_id, name);

--
-- Name: environments environments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.environments
    ADD CONSTRAINT environments_pkey PRIMARY KEY (id);

--
-- Name: invitations invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_pkey PRIMARY KEY (id);

--
-- Name: invitations invitations_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_token_hash_key UNIQUE (token_hash);

--
-- Name: jira_attempts jira_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_attempts
    ADD CONSTRAINT jira_attempts_pkey PRIMARY KEY (state_hash);

--
-- Name: jira_bug_forms jira_bug_forms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_bug_forms
    ADD CONSTRAINT jira_bug_forms_pkey PRIMARY KEY (form_id);

--
-- Name: jira_connections jira_connections_org_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_connections
    ADD CONSTRAINT jira_connections_org_id_user_id_key UNIQUE (org_id, user_id);

--
-- Name: jira_connections jira_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_connections
    ADD CONSTRAINT jira_connections_pkey PRIMARY KEY (id);

--
-- Name: jira_lines jira_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_lines
    ADD CONSTRAINT jira_lines_pkey PRIMARY KEY (org_id, kind, story_key);

--
-- Name: jira_points jira_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_points
    ADD CONSTRAINT jira_points_pkey PRIMARY KEY (share, hour);

--
-- Name: jira_sites jira_sites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_sites
    ADD CONSTRAINT jira_sites_pkey PRIMARY KEY (org_id);

--
-- Name: jobs jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);

--
-- Name: memberships memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_pkey PRIMARY KEY (org_id, user_id);

--
-- Name: oauth_clients oauth_clients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_clients
    ADD CONSTRAINT oauth_clients_pkey PRIMARY KEY (client_id);

--
-- Name: oauth_codes oauth_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_codes
    ADD CONSTRAINT oauth_codes_pkey PRIMARY KEY (code_hash);

--
-- Name: oauth_grants oauth_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_grants
    ADD CONSTRAINT oauth_grants_pkey PRIMARY KEY (id);

--
-- Name: oauth_tokens oauth_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_tokens
    ADD CONSTRAINT oauth_tokens_pkey PRIMARY KEY (token_hash);

--
-- Name: organizations organizations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_pkey PRIMARY KEY (id);

--
-- Name: organizations organizations_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_slug_key UNIQUE (slug);

--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);

--
-- Name: reports reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);

--
-- Name: run_ai_messages run_ai_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_ai_messages
    ADD CONSTRAINT run_ai_messages_pkey PRIMARY KEY (id);

--
-- Name: run_ai_summaries run_ai_summaries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_ai_summaries
    ADD CONSTRAINT run_ai_summaries_pkey PRIMARY KEY (run_id);

--
-- Name: run_batch_skips run_batch_skips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_batch_skips
    ADD CONSTRAINT run_batch_skips_pkey PRIMARY KEY (id);

--
-- Name: run_batches run_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_batches
    ADD CONSTRAINT run_batches_pkey PRIMARY KEY (id);

--
-- Name: run_look_offers run_look_offers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_look_offers
    ADD CONSTRAINT run_look_offers_pkey PRIMARY KEY (run_id, sequence);

--
-- Name: run_network_logs run_network_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_network_logs
    ADD CONSTRAINT run_network_logs_pkey PRIMARY KEY (run_id);

--
-- Name: run_results run_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_results
    ADD CONSTRAINT run_results_pkey PRIMARY KEY (id);

--
-- Name: run_storage run_storage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_storage
    ADD CONSTRAINT run_storage_pkey PRIMARY KEY (run_id);

--
-- Name: runs runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_pkey PRIMARY KEY (id);

--
-- Name: schedule_jira_bugs schedule_jira_bugs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_jira_bugs
    ADD CONSTRAINT schedule_jira_bugs_pkey PRIMARY KEY (session_id, user_id);

--
-- Name: session_lineage_parents session_lineage_parents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_lineage_parents
    ADD CONSTRAINT session_lineage_parents_pkey PRIMARY KEY (id);

--
-- Name: session_lineage session_lineage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_lineage
    ADD CONSTRAINT session_lineage_pkey PRIMARY KEY (id);

--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);

--
-- Name: sso_configs sso_configs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_configs
    ADD CONSTRAINT sso_configs_pkey PRIMARY KEY (org_id);

--
-- Name: sso_domains sso_domains_org_id_domain_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_domains
    ADD CONSTRAINT sso_domains_org_id_domain_key UNIQUE (org_id, domain);

--
-- Name: sso_domains sso_domains_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_domains
    ADD CONSTRAINT sso_domains_pkey PRIMARY KEY (id);

--
-- Name: sso_states sso_states_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_states
    ADD CONSTRAINT sso_states_pkey PRIMARY KEY (id);

--
-- Name: sso_states sso_states_result_code_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_states
    ADD CONSTRAINT sso_states_result_code_hash_key UNIQUE (result_code_hash);

--
-- Name: sso_states sso_states_state_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_states
    ADD CONSTRAINT sso_states_state_hash_key UNIQUE (state_hash);

--
-- Name: staff_members staff_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_members
    ADD CONSTRAINT staff_members_pkey PRIMARY KEY (email);

--
-- Name: step_looks step_looks_action_id_device_engine_platform_headed_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.step_looks
    ADD CONSTRAINT step_looks_action_id_device_engine_platform_headed_key UNIQUE (action_id, device, engine, platform, headed);

--
-- Name: step_looks step_looks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.step_looks
    ADD CONSTRAINT step_looks_pkey PRIMARY KEY (id);

--
-- Name: support_requests support_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_pkey PRIMARY KEY (id);

--
-- Name: test_bugs test_bugs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_bugs
    ADD CONSTRAINT test_bugs_pkey PRIMARY KEY (id);

--
-- Name: test_bugs test_bugs_session_id_bug_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_bugs
    ADD CONSTRAINT test_bugs_session_id_bug_key_key UNIQUE (session_id, bug_key);

--
-- Name: usage_events usage_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_events
    ADD CONSTRAINT usage_events_pkey PRIMARY KEY (id);

--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);

--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

--
-- Name: workers workers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workers
    ADD CONSTRAINT workers_pkey PRIMARY KEY (id);

--
-- Name: zephyr_bug_links zephyr_bug_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zephyr_bug_links
    ADD CONSTRAINT zephyr_bug_links_pkey PRIMARY KEY (org_id, key_id, execution_id, issue_id);

--
-- Name: zephyr_cycles zephyr_cycles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zephyr_cycles
    ADD CONSTRAINT zephyr_cycles_pkey PRIMARY KEY (org_id, key_id, project, day);

--
-- Name: zephyr_settings zephyr_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zephyr_settings
    ADD CONSTRAINT zephyr_settings_pkey PRIMARY KEY (org_id);

--
-- Name: audit_events_org_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_events_org_time_idx ON public.audit_events USING btree (org_id, created_at DESC, id DESC);

--
-- Name: environments_org_lower_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX environments_org_lower_name_key ON public.environments USING btree (org_id, lower(name));

--
-- Name: idx_actions_sequence; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_actions_sequence ON public.actions USING btree (session_id, sequence);

--
-- Name: idx_actions_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_actions_session ON public.actions USING btree (session_id);

--
-- Name: idx_actions_session_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_actions_session_order ON public.actions USING btree (session_id, captured_at, arrival_index);

--
-- Name: idx_actions_source_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_actions_source_action ON public.actions USING btree (source_action_id);

--
-- Name: idx_agent_cloud_commands_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agent_cloud_commands_run ON public.agent_cloud_commands USING btree (run_id) WHERE (taken_at IS NULL);

--
-- Name: idx_agent_cloud_runs_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agent_cloud_runs_org ON public.agent_cloud_runs USING btree (org_id, created_at DESC);

--
-- Name: idx_agent_cloud_runs_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agent_cloud_runs_queue ON public.agent_cloud_runs USING btree (created_at) WHERE ((status)::text = 'queued'::text);

--
-- Name: idx_agent_cloud_runs_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agent_cloud_runs_session ON public.agent_cloud_runs USING btree (session_id) WHERE (session_id IS NOT NULL);

--
-- Name: idx_analytics_name_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_name_time ON public.analytics_events USING btree (name, occurred_at);

--
-- Name: idx_analytics_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_org ON public.analytics_events USING btree (org_id, occurred_at) WHERE (org_id IS NOT NULL);

--
-- Name: idx_analytics_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_time ON public.analytics_events USING btree (occurred_at);

--
-- Name: idx_analytics_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_user ON public.analytics_events USING btree (user_id, occurred_at) WHERE (user_id IS NOT NULL);

--
-- Name: idx_analytics_visitor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_analytics_visitor ON public.analytics_events USING btree (visitor_id, occurred_at) WHERE (visitor_id IS NOT NULL);

--
-- Name: idx_api_keys_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_api_keys_org ON public.api_keys USING btree (org_id);

--
-- Name: idx_auth_handoffs_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auth_handoffs_expires ON public.auth_handoffs USING btree (expires_at);

--
-- Name: idx_code_imports_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_code_imports_org ON public.code_imports USING btree (org_id);

--
-- Name: idx_datasets_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_datasets_org ON public.datasets USING btree (org_id);

--
-- Name: idx_email_outbox_provider_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_email_outbox_provider_id ON public.email_outbox USING btree (provider_id) WHERE (provider_id IS NOT NULL);

--
-- Name: idx_email_outbox_to; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_outbox_to ON public.email_outbox USING btree (to_email, created_at DESC);

--
-- Name: idx_email_tokens_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_tokens_user ON public.email_tokens USING btree (user_id, kind);

--
-- Name: idx_environments_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_environments_org ON public.environments USING btree (org_id);

--
-- Name: idx_invitations_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invitations_org ON public.invitations USING btree (org_id);

--
-- Name: idx_jira_attempts_who; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_jira_attempts_who ON public.jira_attempts USING btree (org_id, user_id);

--
-- Name: idx_jobs_org_completed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_jobs_org_completed ON public.jobs USING btree (org_id, completed_at) WHERE (completed_at IS NOT NULL);

--
-- Name: idx_jobs_org_started; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_jobs_org_started ON public.jobs USING btree (org_id, started_at) WHERE (started_at IS NOT NULL);

--
-- Name: idx_jobs_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_jobs_queue ON public.jobs USING btree (status, kind_required, org_id, created_at);

--
-- Name: idx_jobs_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_jobs_run ON public.jobs USING btree (run_id);

--
-- Name: idx_lineage_child; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lineage_child ON public.session_lineage USING btree (child_session_id);

--
-- Name: idx_lineage_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lineage_parent ON public.session_lineage_parents USING btree (parent_session_id);

--
-- Name: idx_lineage_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lineage_record ON public.session_lineage_parents USING btree (lineage_id);

--
-- Name: idx_memberships_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_memberships_user ON public.memberships USING btree (user_id);

--
-- Name: idx_projects_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_projects_org ON public.projects USING btree (org_id);

--
-- Name: idx_reports_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reports_run ON public.reports USING btree (run_id);

--
-- Name: idx_run_ai_messages_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_ai_messages_run ON public.run_ai_messages USING btree (run_id, created_at);

--
-- Name: idx_run_ai_summaries_queue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_ai_summaries_queue ON public.run_ai_summaries USING btree (created_at) WHERE ((status)::text = ANY ((ARRAY['queued'::character varying, 'working'::character varying])::text[]));

--
-- Name: idx_run_ai_summaries_signature; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_ai_summaries_signature ON public.run_ai_summaries USING btree (signature, created_at DESC) WHERE ((status)::text = 'ready'::text);

--
-- Name: idx_run_batch_skips_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_batch_skips_session ON public.run_batch_skips USING btree (session_id) WHERE (session_id IS NOT NULL);

--
-- Name: idx_run_batches_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_batches_org ON public.run_batches USING btree (org_id);

--
-- Name: idx_run_look_offers_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_look_offers_action ON public.run_look_offers USING btree (action_id) WHERE (action_id IS NOT NULL);

--
-- Name: idx_run_look_offers_whole; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_look_offers_whole ON public.run_look_offers USING btree (run_id) WHERE whole;

--
-- Name: idx_run_results_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_results_action ON public.run_results USING btree (action_id) WHERE (action_id IS NOT NULL);

--
-- Name: idx_run_results_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_results_run ON public.run_results USING btree (run_id);

--
-- Name: idx_run_storage_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_run_storage_org ON public.run_storage USING btree (org_id) INCLUDE (screenshot_bytes, network_log_bytes);

--
-- Name: idx_runs_batch_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_runs_batch_id ON public.runs USING btree (batch_id);

--
-- Name: idx_runs_dataset_row; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_runs_dataset_row ON public.runs USING btree (dataset_row_id) WHERE (dataset_row_id IS NOT NULL);

--
-- Name: idx_runs_finished; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_runs_finished ON public.runs USING btree (session_id, completed_at DESC) WHERE ((status)::text = ANY ((ARRAY['completed'::character varying, 'failed'::character varying])::text[]));

--
-- Name: idx_runs_matrix; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_runs_matrix ON public.runs USING btree (matrix_id) WHERE (matrix_id IS NOT NULL);

--
-- Name: idx_runs_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_runs_session ON public.runs USING btree (session_id);

--
-- Name: idx_sessions_dataset_row; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sessions_dataset_row ON public.sessions USING btree (dataset_row_id) WHERE (dataset_row_id IS NOT NULL);

--
-- Name: idx_sessions_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sessions_project ON public.sessions USING btree (project_id);

--
-- Name: idx_sessions_test_case; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sessions_test_case ON public.sessions USING btree (test_case_key) WHERE (test_case_key IS NOT NULL);

--
-- Name: idx_step_looks_from_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_step_looks_from_run ON public.step_looks USING btree (from_run_id) WHERE (from_run_id IS NOT NULL);

--
-- Name: idx_step_looks_whole; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_step_looks_whole ON public.step_looks USING btree (action_id) WHERE whole;

--
-- Name: idx_support_requests_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_support_requests_org ON public.support_requests USING btree (org_id, created_at DESC);

--
-- Name: idx_test_bugs_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_test_bugs_run ON public.test_bugs USING btree (run_id) WHERE (run_id IS NOT NULL);

--
-- Name: idx_usage_events_org_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_usage_events_org_month ON public.usage_events USING btree (org_id, kind, occurred_at);

--
-- Name: idx_usage_events_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_usage_events_run ON public.usage_events USING btree (run_id) WHERE (run_id IS NOT NULL);

--
-- Name: idx_usage_events_unreported; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_usage_events_unreported ON public.usage_events USING btree (reported_at) WHERE (reported_at IS NULL);

--
-- Name: idx_users_access_waiting; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_access_waiting ON public.users USING btree (created_at) WHERE ((access_status)::text <> 'approved'::text);

--
-- Name: idx_workers_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workers_org ON public.workers USING btree (org_id, last_seen_at DESC);

--
-- Name: idx_workers_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workers_user ON public.workers USING btree (org_id, user_id) WHERE (user_id IS NOT NULL);

--
-- Name: oauth_grants_org_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_grants_org_idx ON public.oauth_grants USING btree (org_id) WHERE (revoked_at IS NULL);

--
-- Name: oauth_grants_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_grants_user_idx ON public.oauth_grants USING btree (user_id);

--
-- Name: oauth_tokens_expiry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_tokens_expiry_idx ON public.oauth_tokens USING btree (expires_at);

--
-- Name: oauth_tokens_grant_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_tokens_grant_idx ON public.oauth_tokens USING btree (grant_id);

--
-- Name: oauth_tokens_parent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX oauth_tokens_parent_idx ON public.oauth_tokens USING btree (parent_hash) WHERE (parent_hash IS NOT NULL);

--
-- Name: run_batches_jira_bugs_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX run_batches_jira_bugs_idx ON public.run_batches USING btree (org_id, created_at) WHERE ((jira_bugs IS NOT NULL) AND (jira_bugs_stopped IS NULL));

--
-- Name: runs_schedule_failed_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX runs_schedule_failed_idx ON public.runs USING btree (session_id, completed_at) WHERE (((triggered_by)::text = 'schedule'::text) AND ((status)::text = 'failed'::text) AND (autobug IS NULL));

--
-- Name: runs_zephyr_execution_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX runs_zephyr_execution_idx ON public.runs USING btree (completed_at) WHERE (zephyr_execution_id IS NOT NULL);

--
-- Name: schedule_jira_bugs_org_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX schedule_jira_bugs_org_idx ON public.schedule_jira_bugs USING btree (org_id) WHERE (stopped IS NULL);

--
-- Name: sso_domains_one_verified; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX sso_domains_one_verified ON public.sso_domains USING btree (domain) WHERE (verified_at IS NOT NULL);

--
-- Name: sso_states_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sso_states_expires ON public.sso_states USING btree (expires_at);

--
-- Name: uq_actions_session_client; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_actions_session_client ON public.actions USING btree (session_id, client_id) WHERE (client_id IS NOT NULL);

--
-- Name: uq_agent_cloud_active_org; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_agent_cloud_active_org ON public.agent_cloud_runs USING btree (org_id) WHERE ((status)::text = ANY ((ARRAY['queued'::character varying, 'running'::character varying])::text[]));

--
-- Name: uq_run_results_run_sequence; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_run_results_run_sequence ON public.run_results USING btree (run_id, sequence);

--
-- Name: uq_sessions_code_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_sessions_code_key ON public.sessions USING btree (code_import_id, code_key) WHERE ((code_import_id IS NOT NULL) AND (code_key IS NOT NULL));

--
-- Name: audit_events audit_events_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON public.audit_events FOR EACH ROW EXECUTE FUNCTION public.audit_events_refuse_update();

--
-- Name: access_invites access_invites_invited_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_invites
    ADD CONSTRAINT access_invites_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: actions actions_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.actions
    ADD CONSTRAINT actions_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

--
-- Name: agent_cloud_commands agent_cloud_commands_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_commands
    ADD CONSTRAINT agent_cloud_commands_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_cloud_runs(id) ON DELETE CASCADE;

--
-- Name: agent_cloud_events agent_cloud_events_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_events
    ADD CONSTRAINT agent_cloud_events_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_cloud_runs(id) ON DELETE CASCADE;

--
-- Name: agent_cloud_runs agent_cloud_runs_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_runs
    ADD CONSTRAINT agent_cloud_runs_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: agent_cloud_runs agent_cloud_runs_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_runs
    ADD CONSTRAINT agent_cloud_runs_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

--
-- Name: agent_cloud_runs agent_cloud_runs_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_runs
    ADD CONSTRAINT agent_cloud_runs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE SET NULL;

--
-- Name: agent_cloud_runs agent_cloud_runs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_runs
    ADD CONSTRAINT agent_cloud_runs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: agent_cloud_shots agent_cloud_shots_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_cloud_shots
    ADD CONSTRAINT agent_cloud_shots_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.agent_cloud_runs(id) ON DELETE CASCADE;

--
-- Name: analytics_events analytics_events_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT analytics_events_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: analytics_events analytics_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.analytics_events
    ADD CONSTRAINT analytics_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: api_keys api_keys_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: api_keys api_keys_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.api_keys
    ADD CONSTRAINT api_keys_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: audit_events audit_events_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_events
    ADD CONSTRAINT audit_events_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: auth_handoffs auth_handoffs_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_handoffs
    ADD CONSTRAINT auth_handoffs_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: auth_handoffs auth_handoffs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auth_handoffs
    ADD CONSTRAINT auth_handoffs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: code_imports code_imports_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.code_imports
    ADD CONSTRAINT code_imports_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: code_imports code_imports_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.code_imports
    ADD CONSTRAINT code_imports_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: code_imports code_imports_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.code_imports
    ADD CONSTRAINT code_imports_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

--
-- Name: dataset_rows dataset_rows_dataset_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dataset_rows
    ADD CONSTRAINT dataset_rows_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES public.datasets(id) ON DELETE CASCADE;

--
-- Name: datasets datasets_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.datasets
    ADD CONSTRAINT datasets_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: dynamic_placeholders dynamic_placeholders_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dynamic_placeholders
    ADD CONSTRAINT dynamic_placeholders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: dynamic_placeholders dynamic_placeholders_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dynamic_placeholders
    ADD CONSTRAINT dynamic_placeholders_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: email_tokens email_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_tokens
    ADD CONSTRAINT email_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: environment_variables environment_variables_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.environment_variables
    ADD CONSTRAINT environment_variables_environment_id_fkey FOREIGN KEY (environment_id) REFERENCES public.environments(id) ON DELETE CASCADE;

--
-- Name: environment_variables environment_variables_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.environment_variables
    ADD CONSTRAINT environment_variables_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: environments environments_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.environments
    ADD CONSTRAINT environments_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: invitations invitations_invited_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: invitations invitations_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: jira_attempts jira_attempts_org_id_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_attempts
    ADD CONSTRAINT jira_attempts_org_id_user_id_fkey FOREIGN KEY (org_id, user_id) REFERENCES public.memberships(org_id, user_id) ON DELETE CASCADE;

--
-- Name: jira_bug_forms jira_bug_forms_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_bug_forms
    ADD CONSTRAINT jira_bug_forms_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: jira_bug_forms jira_bug_forms_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_bug_forms
    ADD CONSTRAINT jira_bug_forms_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE SET NULL;

--
-- Name: jira_bug_forms jira_bug_forms_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_bug_forms
    ADD CONSTRAINT jira_bug_forms_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: jira_connections jira_connections_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_connections
    ADD CONSTRAINT jira_connections_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.jira_sites(org_id) ON DELETE CASCADE;

--
-- Name: jira_connections jira_connections_org_id_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_connections
    ADD CONSTRAINT jira_connections_org_id_user_id_fkey FOREIGN KEY (org_id, user_id) REFERENCES public.memberships(org_id, user_id) ON DELETE CASCADE;

--
-- Name: jira_lines jira_lines_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_lines
    ADD CONSTRAINT jira_lines_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.jira_sites(org_id) ON DELETE CASCADE;

--
-- Name: jira_sites jira_sites_autobugs_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_sites
    ADD CONSTRAINT jira_sites_autobugs_by_fkey FOREIGN KEY (autobugs_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: jira_sites jira_sites_chosen_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_sites
    ADD CONSTRAINT jira_sites_chosen_by_fkey FOREIGN KEY (chosen_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: jira_sites jira_sites_lines_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_sites
    ADD CONSTRAINT jira_sites_lines_by_fkey FOREIGN KEY (lines_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: jira_sites jira_sites_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jira_sites
    ADD CONSTRAINT jira_sites_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: jobs jobs_from_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_from_worker_id_fkey FOREIGN KEY (from_worker_id) REFERENCES public.workers(id) ON DELETE SET NULL;

--
-- Name: jobs jobs_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: jobs jobs_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: jobs jobs_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: jobs jobs_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.workers(id) ON DELETE SET NULL;

--
-- Name: memberships memberships_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: memberships memberships_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: oauth_codes oauth_codes_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_codes
    ADD CONSTRAINT oauth_codes_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.oauth_clients(client_id) ON DELETE CASCADE;

--
-- Name: oauth_codes oauth_codes_grant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_codes
    ADD CONSTRAINT oauth_codes_grant_id_fkey FOREIGN KEY (grant_id) REFERENCES public.oauth_grants(id) ON DELETE SET NULL;

--
-- Name: oauth_codes oauth_codes_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_codes
    ADD CONSTRAINT oauth_codes_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: oauth_codes oauth_codes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_codes
    ADD CONSTRAINT oauth_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: oauth_grants oauth_grants_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_grants
    ADD CONSTRAINT oauth_grants_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.oauth_clients(client_id) ON DELETE CASCADE;

--
-- Name: oauth_grants oauth_grants_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_grants
    ADD CONSTRAINT oauth_grants_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: oauth_grants oauth_grants_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_grants
    ADD CONSTRAINT oauth_grants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: oauth_tokens oauth_tokens_grant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oauth_tokens
    ADD CONSTRAINT oauth_tokens_grant_id_fkey FOREIGN KEY (grant_id) REFERENCES public.oauth_grants(id) ON DELETE CASCADE;

--
-- Name: projects projects_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: reports reports_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: run_ai_messages run_ai_messages_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_ai_messages
    ADD CONSTRAINT run_ai_messages_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: run_ai_messages run_ai_messages_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_ai_messages
    ADD CONSTRAINT run_ai_messages_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: run_ai_summaries run_ai_summaries_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_ai_summaries
    ADD CONSTRAINT run_ai_summaries_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: run_ai_summaries run_ai_summaries_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_ai_summaries
    ADD CONSTRAINT run_ai_summaries_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: run_batch_skips run_batch_skips_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_batch_skips
    ADD CONSTRAINT run_batch_skips_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.run_batches(id) ON DELETE CASCADE;

--
-- Name: run_batch_skips run_batch_skips_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_batch_skips
    ADD CONSTRAINT run_batch_skips_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

--
-- Name: run_batches run_batches_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_batches
    ADD CONSTRAINT run_batches_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: run_look_offers run_look_offers_action_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_look_offers
    ADD CONSTRAINT run_look_offers_action_id_fkey FOREIGN KEY (action_id) REFERENCES public.actions(id) ON DELETE CASCADE;

--
-- Name: run_look_offers run_look_offers_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_look_offers
    ADD CONSTRAINT run_look_offers_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: run_network_logs run_network_logs_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_network_logs
    ADD CONSTRAINT run_network_logs_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: run_results run_results_action_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_results
    ADD CONSTRAINT run_results_action_id_fkey FOREIGN KEY (action_id) REFERENCES public.actions(id) ON DELETE SET NULL;

--
-- Name: run_results run_results_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_results
    ADD CONSTRAINT run_results_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: run_storage run_storage_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_storage
    ADD CONSTRAINT run_storage_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: run_storage run_storage_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.run_storage
    ADD CONSTRAINT run_storage_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE CASCADE;

--
-- Name: runs runs_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.run_batches(id) ON DELETE SET NULL;

--
-- Name: runs runs_dataset_row_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_dataset_row_id_fkey FOREIGN KEY (dataset_row_id) REFERENCES public.dataset_rows(id) ON DELETE SET NULL;

--
-- Name: runs runs_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_environment_id_fkey FOREIGN KEY (environment_id) REFERENCES public.environments(id) ON DELETE SET NULL;

--
-- Name: runs runs_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

--
-- Name: runs runs_started_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_started_by_fkey FOREIGN KEY (started_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: runs runs_worker_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.workers(id) ON DELETE SET NULL;

--
-- Name: schedule_jira_bugs schedule_jira_bugs_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_jira_bugs
    ADD CONSTRAINT schedule_jira_bugs_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: schedule_jira_bugs schedule_jira_bugs_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_jira_bugs
    ADD CONSTRAINT schedule_jira_bugs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

--
-- Name: schedule_jira_bugs schedule_jira_bugs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedule_jira_bugs
    ADD CONSTRAINT schedule_jira_bugs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: session_lineage session_lineage_child_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_lineage
    ADD CONSTRAINT session_lineage_child_session_id_fkey FOREIGN KEY (child_session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

--
-- Name: session_lineage_parents session_lineage_parents_lineage_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_lineage_parents
    ADD CONSTRAINT session_lineage_parents_lineage_id_fkey FOREIGN KEY (lineage_id) REFERENCES public.session_lineage(id) ON DELETE CASCADE;

--
-- Name: session_lineage_parents session_lineage_parents_parent_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_lineage_parents
    ADD CONSTRAINT session_lineage_parents_parent_session_id_fkey FOREIGN KEY (parent_session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

--
-- Name: sessions sessions_code_import_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_code_import_id_fkey FOREIGN KEY (code_import_id) REFERENCES public.code_imports(id) ON DELETE SET NULL;

--
-- Name: sessions sessions_dataset_row_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_dataset_row_id_fkey FOREIGN KEY (dataset_row_id) REFERENCES public.dataset_rows(id) ON DELETE SET NULL;

--
-- Name: sessions sessions_default_environment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_default_environment_id_fkey FOREIGN KEY (default_environment_id) REFERENCES public.environments(id) ON DELETE SET NULL;

--
-- Name: sessions sessions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;

--
-- Name: sso_configs sso_configs_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_configs
    ADD CONSTRAINT sso_configs_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: sso_domains sso_domains_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_domains
    ADD CONSTRAINT sso_domains_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: sso_states sso_states_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_states
    ADD CONSTRAINT sso_states_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: sso_states sso_states_result_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sso_states
    ADD CONSTRAINT sso_states_result_user_id_fkey FOREIGN KEY (result_user_id) REFERENCES public.users(id) ON DELETE CASCADE;

--
-- Name: staff_members staff_members_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_members
    ADD CONSTRAINT staff_members_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: step_looks step_looks_accepted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.step_looks
    ADD CONSTRAINT step_looks_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: step_looks step_looks_action_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.step_looks
    ADD CONSTRAINT step_looks_action_id_fkey FOREIGN KEY (action_id) REFERENCES public.actions(id) ON DELETE CASCADE;

--
-- Name: step_looks step_looks_from_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.step_looks
    ADD CONSTRAINT step_looks_from_run_id_fkey FOREIGN KEY (from_run_id) REFERENCES public.runs(id) ON DELETE SET NULL;

--
-- Name: support_requests support_requests_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_requests
    ADD CONSTRAINT support_requests_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE SET NULL;

--
-- Name: test_bugs test_bugs_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_bugs
    ADD CONSTRAINT test_bugs_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: test_bugs test_bugs_rerun_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_bugs
    ADD CONSTRAINT test_bugs_rerun_run_id_fkey FOREIGN KEY (rerun_run_id) REFERENCES public.runs(id) ON DELETE SET NULL;

--
-- Name: test_bugs test_bugs_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_bugs
    ADD CONSTRAINT test_bugs_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE SET NULL;

--
-- Name: test_bugs test_bugs_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.test_bugs
    ADD CONSTRAINT test_bugs_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

--
-- Name: usage_events usage_events_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_events
    ADD CONSTRAINT usage_events_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: usage_events usage_events_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usage_events
    ADD CONSTRAINT usage_events_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id) ON DELETE SET NULL;

--
-- Name: users users_access_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_access_decided_by_fkey FOREIGN KEY (access_decided_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: workers workers_api_key_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workers
    ADD CONSTRAINT workers_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.api_keys(id) ON DELETE SET NULL;

--
-- Name: workers workers_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workers
    ADD CONSTRAINT workers_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: workers workers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workers
    ADD CONSTRAINT workers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- Name: zephyr_bug_links zephyr_bug_links_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zephyr_bug_links
    ADD CONSTRAINT zephyr_bug_links_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: zephyr_cycles zephyr_cycles_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zephyr_cycles
    ADD CONSTRAINT zephyr_cycles_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: zephyr_settings zephyr_settings_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zephyr_settings
    ADD CONSTRAINT zephyr_settings_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;

--
-- Name: zephyr_settings zephyr_settings_set_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.zephyr_settings
    ADD CONSTRAINT zephyr_settings_set_by_fkey FOREIGN KEY (set_by) REFERENCES public.users(id) ON DELETE SET NULL;

--
-- PostgreSQL database dump complete
--

-- The Default workspace: requests with the legacy single keys (QA_DASHBOARD_KEY / QA_CI_KEY) and the
-- server's own runner key belong to it (default_org_id()).
INSERT INTO public.organizations (name, slug) VALUES ('Default', 'default') ON CONFLICT (slug) DO NOTHING;
