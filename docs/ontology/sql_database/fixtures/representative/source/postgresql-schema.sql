-- Synthetic PostgreSQL starting schema for the Narys SQL ontology.
CREATE TABLE public.users (
    team_id bigint NOT NULL,
    id bigint NOT NULL,
    CONSTRAINT users_pkey PRIMARY KEY (team_id, id)
);

CREATE TABLE public.files (
    id bigint NOT NULL,
    team_id bigint NOT NULL,
    user_id bigint NOT NULL,
    created_at text NOT NULL,
    reserved boolean NOT NULL DEFAULT FALSE,
    CONSTRAINT files_pkey PRIMARY KEY (id),
    CONSTRAINT files_owner_fkey FOREIGN KEY (team_id, user_id)
        REFERENCES public.users (team_id, id)
);

CREATE INDEX files_owner_created_idx ON public.files (user_id, created_at);

CREATE ROLE app_writer LOGIN;
GRANT INSERT, SELECT, UPDATE ON public.files TO app_writer;
