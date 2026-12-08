-- =============================================================================
-- DevBoard AI — Hardened Row Level Security (RLS) & RBAC Migration
-- Replaces all permissive USING (true) / WITH CHECK (true) policies with
-- strict project-owner and collaborator-role (Admin, Contributor, Viewer) checks.
-- Safe to run multiple times (idempotent).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Security-Definer Role Resolution Helpers (Prevents RLS Recursion)
-- -----------------------------------------------------------------------------

create or replace function public.is_project_owner(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.projects
        where id = p_project_id
          and user_id = auth.uid()
    );
$$;

create or replace function public.is_same_project_owner(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.projects
        where id = p_project_id
          and user_id = p_user_id
    );
$$;

create or replace function public.get_project_role(p_project_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
    select case
        when auth.uid() is null then null
        when exists (
            select 1
            from public.projects
            where id = p_project_id
              and user_id = auth.uid()
        ) then 'Owner'
        else (
            select pc.role
            from public.project_collaborators pc
            where pc.project_id = p_project_id
              and lower(pc.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
            order by case pc.role
                when 'Admin' then 1
                when 'Contributor' then 2
                when 'Viewer' then 3
                else 4
            end
            limit 1
        )
    end;
$$;

create or replace function public.has_project_role(p_project_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(public.get_project_role(p_project_id) = any(p_roles), false);
$$;

create or replace function public.get_task_project_id(p_task_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
    select project_id
    from public.tasks
    where id = p_task_id;
$$;

revoke all on function public.is_project_owner(uuid) from public;
revoke all on function public.is_same_project_owner(uuid, uuid) from public;
revoke all on function public.get_project_role(uuid) from public;
revoke all on function public.has_project_role(uuid, text[]) from public;
revoke all on function public.get_task_project_id(uuid) from public;

grant execute on function public.is_project_owner(uuid) to authenticated;
grant execute on function public.is_same_project_owner(uuid, uuid) to authenticated;
grant execute on function public.get_project_role(uuid) to authenticated;
grant execute on function public.has_project_role(uuid, text[]) to authenticated;
grant execute on function public.get_task_project_id(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Lock Down Anonymous Access & Ensure Authenticated Grants
-- -----------------------------------------------------------------------------

revoke all on public.projects from anon;
revoke all on public.tasks from anon;
revoke all on public.project_collaborators from anon;
revoke all on public.github_connections from anon;
revoke all on public.repository_connections from anon;
revoke all on public.task_github_links from anon;

grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, update, delete on public.project_collaborators to authenticated;
grant select, insert, update, delete on public.github_connections to authenticated;
grant select, insert, update, delete on public.repository_connections to authenticated;
grant select, insert, update, delete on public.task_github_links to authenticated;

-- -----------------------------------------------------------------------------
-- 2B. Cleanly Drop ALL Existing Policies on Core Tables (Prevents Stray Conflicts)
-- -----------------------------------------------------------------------------

do $$
declare
    pol record;
begin
    for pol in
        select schemaname, tablename, policyname
        from pg_policies
        where schemaname = 'public'
          and tablename in (
              'projects',
              'tasks',
              'project_collaborators',
              'repository_connections',
              'task_github_links',
              'github_connections'
          )
    loop
        execute format('drop policy if exists %I on %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
    end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 3. PROJECTS Policies (Owner: Full | Admin: Read/Update | Contributor/Viewer: Read)
-- -----------------------------------------------------------------------------

alter table public.projects enable row level security;

create policy "projects_select_policy"
    on public.projects for select
    to authenticated
    using (
        auth.uid() = user_id
        or public.has_project_role(id, array['Admin', 'Contributor', 'Viewer'])
    );

create policy "projects_insert_policy"
    on public.projects for insert
    to authenticated
    with check (auth.uid() = user_id);

create policy "projects_update_policy"
    on public.projects for update
    to authenticated
    using (
        auth.uid() = user_id
        or public.has_project_role(id, array['Admin'])
    )
    with check (
        (
            auth.uid() = user_id
            or public.has_project_role(id, array['Admin'])
        )
        and public.is_same_project_owner(id, user_id)
    );

create policy "projects_delete_policy"
    on public.projects for delete
    to authenticated
    using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 4. PROJECT_COLLABORATORS Policies (Replaces USING (true) / WITH CHECK (true))
-- -----------------------------------------------------------------------------

alter table public.project_collaborators enable row level security;

-- Remove duplicate collaborator rows before adding unique index
delete from public.project_collaborators a
using public.project_collaborators b
where a.ctid < b.ctid
  and a.project_id = b.project_id
  and lower(a.email) = lower(b.email);

drop policy if exists "Allow authenticated users to read collaborators" on public.project_collaborators;
drop policy if exists "Allow authenticated users to insert collaborators" on public.project_collaborators;
drop policy if exists "Allow authenticated users to delete collaborators" on public.project_collaborators;
drop policy if exists "collaborators_select_policy" on public.project_collaborators;
drop policy if exists "collaborators_insert_policy" on public.project_collaborators;
drop policy if exists "collaborators_update_policy" on public.project_collaborators;
drop policy if exists "collaborators_delete_policy" on public.project_collaborators;

create policy "collaborators_select_policy"
    on public.project_collaborators for select
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin', 'Contributor', 'Viewer'])
    );

create policy "collaborators_insert_policy"
    on public.project_collaborators for insert
    to authenticated
    with check (
        public.has_project_role(project_id, array['Owner', 'Admin'])
    );

create policy "collaborators_update_policy"
    on public.project_collaborators for update
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin'])
    )
    with check (
        public.has_project_role(project_id, array['Owner', 'Admin'])
    );

create policy "collaborators_delete_policy"
    on public.project_collaborators for delete
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin'])
        or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    );

-- -----------------------------------------------------------------------------
-- 5. TASKS Policies (Replaces USING (true) / WITH CHECK (true))
--    Owner/Admin: Full | Contributor: Read/Create/Update/Delete Own | Viewer: Read-Only
-- -----------------------------------------------------------------------------

alter table public.tasks enable row level security;

drop policy if exists "Users can view their own tasks" on public.tasks;
drop policy if exists "Users can view own tasks" on public.tasks;
drop policy if exists "Users can insert their own tasks" on public.tasks;
drop policy if exists "Users can update their own tasks" on public.tasks;
drop policy if exists "Users can delete their own tasks" on public.tasks;
drop policy if exists "Allow authenticated users to read tasks" on public.tasks;
drop policy if exists "Allow authenticated users to write tasks" on public.tasks;
drop policy if exists "Allow authenticated users to update tasks" on public.tasks;
drop policy if exists "tasks_select_policy" on public.tasks;
drop policy if exists "tasks_insert_policy" on public.tasks;
drop policy if exists "tasks_update_policy" on public.tasks;
drop policy if exists "tasks_delete_policy" on public.tasks;

create policy "tasks_select_policy"
    on public.tasks for select
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin', 'Contributor', 'Viewer'])
    );

create policy "tasks_insert_policy"
    on public.tasks for insert
    to authenticated
    with check (
        auth.uid() = user_id
        and public.has_project_role(project_id, array['Owner', 'Admin', 'Contributor'])
    );

create policy "tasks_update_policy"
    on public.tasks for update
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin', 'Contributor'])
    )
    with check (
        public.has_project_role(project_id, array['Owner', 'Admin', 'Contributor'])
    );

create policy "tasks_delete_policy"
    on public.tasks for delete
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin'])
        or (
            auth.uid() = user_id
            and public.has_project_role(project_id, array['Contributor'])
        )
    );

-- -----------------------------------------------------------------------------
-- 6. REPOSITORY_CONNECTIONS Policies (Team-visible, Owner/Admin managed)
-- -----------------------------------------------------------------------------

alter table public.repository_connections enable row level security;

drop policy if exists "Users can view their own repository connections" on public.repository_connections;
drop policy if exists "Users can insert their own repository connections" on public.repository_connections;
drop policy if exists "Users can update their own repository connections" on public.repository_connections;
drop policy if exists "Users can delete their own repository connections" on public.repository_connections;
drop policy if exists "repo_connections_select_policy" on public.repository_connections;
drop policy if exists "repo_connections_insert_policy" on public.repository_connections;
drop policy if exists "repo_connections_update_policy" on public.repository_connections;
drop policy if exists "repo_connections_delete_policy" on public.repository_connections;

create policy "repo_connections_select_policy"
    on public.repository_connections for select
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin', 'Contributor', 'Viewer'])
    );

create policy "repo_connections_insert_policy"
    on public.repository_connections for insert
    to authenticated
    with check (
        auth.uid() = user_id
        and public.has_project_role(project_id, array['Owner', 'Admin'])
    );

create policy "repo_connections_update_policy"
    on public.repository_connections for update
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin'])
    )
    with check (
        public.has_project_role(project_id, array['Owner', 'Admin'])
    );

create policy "repo_connections_delete_policy"
    on public.repository_connections for delete
    to authenticated
    using (
        public.has_project_role(project_id, array['Owner', 'Admin'])
    );

-- -----------------------------------------------------------------------------
-- 7. TASK_GITHUB_LINKS Policies (Project-scoped via task's project_id)
-- -----------------------------------------------------------------------------

alter table public.task_github_links enable row level security;

drop policy if exists "Users can view their own task github links" on public.task_github_links;
drop policy if exists "Users can insert their own task github links" on public.task_github_links;
drop policy if exists "Users can update their own task github links" on public.task_github_links;
drop policy if exists "Users can delete their own task github links" on public.task_github_links;
drop policy if exists "task_github_links_select_policy" on public.task_github_links;
drop policy if exists "task_github_links_insert_policy" on public.task_github_links;
drop policy if exists "task_github_links_update_policy" on public.task_github_links;
drop policy if exists "task_github_links_delete_policy" on public.task_github_links;

create policy "task_github_links_select_policy"
    on public.task_github_links for select
    to authenticated
    using (
        public.has_project_role(public.get_task_project_id(task_id), array['Owner', 'Admin', 'Contributor', 'Viewer'])
    );

create policy "task_github_links_insert_policy"
    on public.task_github_links for insert
    to authenticated
    with check (
        auth.uid() = user_id
        and public.has_project_role(public.get_task_project_id(task_id), array['Owner', 'Admin', 'Contributor'])
    );

create policy "task_github_links_update_policy"
    on public.task_github_links for update
    to authenticated
    using (
        public.has_project_role(public.get_task_project_id(task_id), array['Owner', 'Admin', 'Contributor'])
    )
    with check (
        public.has_project_role(public.get_task_project_id(task_id), array['Owner', 'Admin', 'Contributor'])
    );

create policy "task_github_links_delete_policy"
    on public.task_github_links for delete
    to authenticated
    using (
        public.has_project_role(public.get_task_project_id(task_id), array['Owner', 'Admin', 'Contributor'])
    );

-- -----------------------------------------------------------------------------
-- 8. GITHUB_CONNECTIONS Policies (Strictly Per-User Private OAuth Token)
-- -----------------------------------------------------------------------------

alter table public.github_connections enable row level security;

drop policy if exists "Users can view their own github connection" on public.github_connections;
drop policy if exists "Users can insert their own github connection" on public.github_connections;
drop policy if exists "Users can update their own github connection" on public.github_connections;
drop policy if exists "Users can delete their own github connection" on public.github_connections;

create policy "Users can view their own github connection"
    on public.github_connections for select
    to authenticated
    using (auth.uid() = user_id);

create policy "Users can insert their own github connection"
    on public.github_connections for insert
    to authenticated
    with check (auth.uid() = user_id);

create policy "Users can update their own github connection"
    on public.github_connections for update
    to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users can delete their own github connection"
    on public.github_connections for delete
    to authenticated
    using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 9. Performance & Integrity Indexes
-- -----------------------------------------------------------------------------

create index if not exists projects_user_id_idx
    on public.projects (user_id);

create index if not exists tasks_project_id_idx
    on public.tasks (project_id);

create index if not exists tasks_user_id_idx
    on public.tasks (user_id);

create index if not exists project_collaborators_project_id_idx
    on public.project_collaborators (project_id);

create index if not exists project_collaborators_email_lower_idx
    on public.project_collaborators (lower(email));

create unique index if not exists project_collaborators_project_email_uidx
    on public.project_collaborators (project_id, lower(email));

-- -----------------------------------------------------------------------------
-- 10. Real Project Owner Lookup RPC (So Collaborators See Actual Owner)
-- -----------------------------------------------------------------------------

create or replace function public.get_project_owner_info(p_project_id uuid)
returns table (
    user_id uuid,
    email text,
    display_name text
)
language sql
stable
security definer
set search_path = public, auth
as $$
    select
        u.id as user_id,
        u.email::text as email,
        coalesce(
            nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
            split_part(u.email::text, '@', 1)
        ) as display_name
    from public.projects p
    join auth.users u on u.id = p.user_id
    where p.id = p_project_id
      and public.has_project_role(p_project_id, array['Owner', 'Admin', 'Contributor', 'Viewer']);
$$;

revoke all on function public.get_project_owner_info(uuid) from public;
grant execute on function public.get_project_owner_info(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 11. Atomic Progress Sync Trigger (Fixes 403 When Contributors Mutate Tasks)
-- -----------------------------------------------------------------------------

create or replace function public.sync_project_progress_from_tasks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_project_id uuid;
    v_total integer;
    v_completed integer;
    v_progress integer;
begin
    v_project_id := coalesce(new.project_id, old.project_id);
    if v_project_id is null then
        return null;
    end if;

    select
        count(*),
        count(*) filter (where status = 'Completed')
    into v_total, v_completed
    from public.tasks
    where project_id = v_project_id;

    v_progress := case
        when v_total > 0 then round((v_completed::numeric / v_total::numeric) * 100)::integer
        else 0
    end;

    update public.projects
    set progress = v_progress
    where id = v_project_id;

    return null;
end;
$$;

drop trigger if exists trg_sync_project_progress on public.tasks;
create trigger trg_sync_project_progress
    after insert or update of status or delete on public.tasks
    for each row
    execute function public.sync_project_progress_from_tasks();

-- -----------------------------------------------------------------------------
-- 12. Task Assignment (assignee_id) & Verified Member Directory RPCs
-- -----------------------------------------------------------------------------

alter table public.tasks
    add column if not exists assignee_id uuid references auth.users(id) on delete set null;

create index if not exists tasks_assignee_id_idx
    on public.tasks (assignee_id);

create or replace function public.get_project_members(p_project_id uuid)
returns table (
    user_id uuid,
    email text,
    display_name text,
    role text
)
language sql
stable
security definer
set search_path = public, auth
as $$
    with authorized as (
        select public.has_project_role(p_project_id, array['Owner', 'Admin', 'Contributor', 'Viewer']) as allowed
    )
    select
        u.id as user_id,
        u.email::text as email,
        coalesce(
            nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
            split_part(u.email::text, '@', 1)
        ) as display_name,
        'Owner'::text as role
    from public.projects p
    join auth.users u on u.id = p.user_id
    cross join authorized a
    where a.allowed
      and p.id = p_project_id

    union all

    select
        u.id as user_id,
        pc.email::text as email,
        coalesce(
            nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
            split_part(pc.email::text, '@', 1)
        ) as display_name,
        pc.role::text as role
    from public.project_collaborators pc
    left join auth.users u on lower(u.email::text) = lower(pc.email)
    cross join authorized a
    where a.allowed
      and pc.project_id = p_project_id
      and not exists (
          select 1
          from public.projects p2
          where p2.id = p_project_id
            and u.id is not null
            and p2.user_id = u.id
      );
$$;

create or replace function public.get_workspace_member_profiles()
returns table (
    user_id uuid,
    email text,
    display_name text
)
language sql
stable
security definer
set search_path = public, auth
as $$
    with accessible_projects as (
        select p.id, p.user_id
        from public.projects p
        where auth.uid() is not null
          and public.has_project_role(p.id, array['Owner', 'Admin', 'Contributor', 'Viewer'])
    ),
    member_users as (
        select ap.user_id as uid from accessible_projects ap
        union
        select u.id as uid
        from accessible_projects ap
        join public.project_collaborators pc on pc.project_id = ap.id
        join auth.users u on lower(u.email::text) = lower(pc.email)
    )
    select
        u.id as user_id,
        u.email::text as email,
        coalesce(
            nullif(trim(u.raw_user_meta_data ->> 'username'), ''),
            split_part(u.email::text, '@', 1)
        ) as display_name
    from member_users m
    join auth.users u on u.id = m.uid
    where u.email is not null;
$$;

revoke all on function public.get_project_members(uuid) from public;
revoke all on function public.get_workspace_member_profiles() from public;
grant execute on function public.get_project_members(uuid) to authenticated;
grant execute on function public.get_workspace_member_profiles() to authenticated;

-- -----------------------------------------------------------------------------
-- 13. Persistent Multi-User Notifications + Automatic Event Triggers
-- -----------------------------------------------------------------------------

create table if not exists public.notifications (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    message text not null,
    type text not null default 'info' check (type in ('info', 'success', 'warning', 'ai')),
    link_path text,
    read boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
    on public.notifications (user_id, created_at desc);

revoke all on public.notifications from anon;
grant select, insert, update, delete on public.notifications to authenticated;
alter table public.notifications enable row level security;

drop policy if exists "notifications_select_policy" on public.notifications;
drop policy if exists "notifications_insert_policy" on public.notifications;
drop policy if exists "notifications_update_policy" on public.notifications;
drop policy if exists "notifications_delete_policy" on public.notifications;

create policy "notifications_select_policy"
    on public.notifications for select
    to authenticated
    using (auth.uid() = user_id);

create policy "notifications_insert_policy"
    on public.notifications for insert
    to authenticated
    with check (auth.uid() = user_id);

create policy "notifications_update_policy"
    on public.notifications for update
    to authenticated
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "notifications_delete_policy"
    on public.notifications for delete
    to authenticated
    using (auth.uid() = user_id);

create or replace function public.notify_on_task_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    v_project_name text;
begin
    if new.assignee_id is null then
        return null;
    end if;

    if tg_op = 'UPDATE' and old.assignee_id is not distinct from new.assignee_id then
        return null;
    end if;

    if auth.uid() is not null and new.assignee_id = auth.uid() then
        return null;
    end if;

    select name into v_project_name
    from public.projects
    where id = new.project_id;

    insert into public.notifications (user_id, title, message, type, link_path)
    values (
        new.assignee_id,
        'Task Assigned',
        '"' || left(new.title, 80) || '" in ' || coalesce(v_project_name, 'a project') || ' was assigned to you.',
        'info',
        '/tasks'
    );

    return null;
end;
$$;

drop trigger if exists trg_notify_task_assigned on public.tasks;
create trigger trg_notify_task_assigned
    after insert or update of assignee_id on public.tasks
    for each row
    execute function public.notify_on_task_assignment();

create or replace function public.notify_on_collaborator_invited()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
    v_target_user_id uuid;
    v_project_name text;
begin
    select u.id into v_target_user_id
    from auth.users u
    where lower(u.email::text) = lower(new.email)
    limit 1;

    if v_target_user_id is null then
        return null;
    end if;

    if auth.uid() is not null and v_target_user_id = auth.uid() then
        return null;
    end if;

    select name into v_project_name
    from public.projects
    where id = new.project_id;

    insert into public.notifications (user_id, title, message, type, link_path)
    values (
        v_target_user_id,
        'Added to Project Team',
        'You were added as ' || new.role || ' on ' || coalesce(v_project_name, 'a project') || '.',
        'success',
        '/projects/' || new.project_id::text
    );

    return null;
end;
$$;

drop trigger if exists trg_notify_collaborator_invited on public.project_collaborators;
create trigger trg_notify_collaborator_invited
    after insert on public.project_collaborators
    for each row
    execute function public.notify_on_collaborator_invited();

-- -----------------------------------------------------------------------------
-- 14. Enable Supabase Realtime Live Workspace Sync
-- -----------------------------------------------------------------------------

do $$
declare
    tbl text;
begin
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
        foreach tbl in array array['projects', 'tasks', 'task_github_links', 'notifications']
        loop
            if not exists (
                select 1
                from pg_publication_tables
                where pubname = 'supabase_realtime'
                  and schemaname = 'public'
                  and tablename = tbl
            ) then
                execute format('alter publication supabase_realtime add table public.%I;', tbl);
            end if;
        end loop;
    end if;
end $$;
