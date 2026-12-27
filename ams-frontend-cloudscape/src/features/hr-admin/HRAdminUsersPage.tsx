import { Alert, Badge, Box, Button, ContentLayout, Header, SpaceBetween, Table, Tabs } from "@cloudscape-design/components";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ListFilters, ListPagination, type ListFacet } from "../../components/shared/ListFilters";
import { useListControls } from "../../components/shared/useListControls";
import { createUser, deleteUser, listUserManagementAuditLogs, listUsers, updateUser, updateUserPassword } from "../../lib/api/ams";
import { useAuth } from "../../providers/auth-context";
import type { UserAccount, UserManagementAuditLog } from "../../types/ams";
import { formatDateTime, humanizeEnum } from "../../utils/format";
import {
  DeleteUserModal, PasswordChangeModal, UserEditorModal,
  type DeleteUserTarget, type PasswordChangeTarget, type UserEditor,
} from "../admin/UserManagementDialogs";
import { HR_ROLE_OPTIONS } from "../admin/userRoleOptions";

const userFacets: ListFacet[] = [
  { key: "role", label: "Role", options: HR_ROLE_OPTIONS.map(({ label, value }) => ({ label: label ?? "", value: value ?? "" })) },
  { key: "status", label: "Account status", options: [
    { label: "Active", value: "ACTIVE" }, { label: "Suspended", value: "SUSPENDED" },
  ] },
];

export function HRAdminUsersPage() {
  const { products, session } = useAuth();
  const access = products.find((entry) => entry.product_key === "HR_ADMIN");
  const manageableRoles = access?.manageable_user_roles ?? [];
  const queryClient = useQueryClient();
  const userControls = useListControls("hr-users", ["role", "status"]);
  const auditControls = useListControls("hr-user-audit", []);
  const [editor, setEditor] = useState<UserEditor>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteUserTarget>(null);
  const [passwordTarget, setPasswordTarget] = useState<PasswordChangeTarget>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const users = useQuery({
    queryKey: ["hr-admin-users", userControls.query],
    queryFn: () => listUsers(userControls.page, userControls.query.limit, userControls.query, "HR_ADMIN"),
  });
  const audit = useQuery({
    queryKey: ["hr-admin-user-audit", auditControls.query],
    queryFn: () => listUserManagementAuditLogs(auditControls.page, auditControls.query.limit, auditControls.query, "HR_ADMIN"),
  });
  const startAction = () => {
    setError("");
    setStatus("");
  };
  const completeAction = (message: string) => {
    setEditor(null);
    setDeleteTarget(null);
    setPasswordTarget(null);
    setStatus(message);
    void queryClient.invalidateQueries({ queryKey: ["hr-admin-users"] });
    void queryClient.invalidateQueries({ queryKey: ["hr-admin-user-audit"] });
  };
  const handleError = (failure: Error) => setError(failure.message);
  const save = useMutation({
    mutationFn: async ({ mode, id, password, product_status, first_name, last_name, email, role, status }: NonNullable<UserEditor>) => {
      const fields = { first_name, last_name, email, role, status };
      if (mode === "create") {
        await createUser({ ...fields, password }, "HR_ADMIN");
      } else if (id) {
        await updateUser(id, { ...fields, product_status }, "HR_ADMIN");
      }
    },
    onSuccess: () => completeAction("User saved."),
    onError: handleError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteUser(id, "HR_ADMIN"),
    onSuccess: () => completeAction("User deleted."),
    onError: handleError,
  });
  const reset = useMutation({
    mutationFn: (target: NonNullable<PasswordChangeTarget>) => updateUserPassword(target.id, { new_password: target.newPassword }, "HR_ADMIN"),
    onSuccess: () => completeAction("Password updated."),
    onError: handleError,
  });

  return (
    <ContentLayout header={<Header variant="h1" actions={
      <Button variant="primary" disabled={!manageableRoles.length} onClick={() => {
        startAction();
        setEditor({ mode: "create", first_name: "", last_name: "", email: "", password: "", role: "USER", status: "ACTIVE" });
      }}>Add user</Button>
    }>Users</Header>}>
      {status && <Alert type="success">{status}</Alert>}
      <Tabs tabs={[
        {
          id: "users", label: "Directory",
          content: <Table<UserAccount>
            className="hr-registry"
            ariaLabels={{ tableLabel: "HR/Admin users" }}
            trackBy="user_id"
            header={<Header counter={`(${users.data?.meta.total ?? 0})`}>HR/Admin users</Header>}
            filter={<ListFilters controls={userControls} label="Search HR/Admin users" facets={userFacets} />}
            pagination={<ListPagination controls={userControls} meta={users.data?.meta} />}
            items={users.data?.data ?? []}
            loading={users.isPending}
            empty={users.isError
              ? <Alert type="error" action={<Button onClick={() => void users.refetch()}>Retry</Button>}>{users.error.message}</Alert>
              : <Box textAlign="center" padding="m">{userControls.hasCriteria ? "No matching users." : "No HR/Admin users yet."}</Box>}
            columnDefinitions={[
              { id: "name", header: "Name", cell: (user) => `${user.first_name} ${user.last_name}` },
              { id: "email", header: "Email", cell: (user) => user.email },
              { id: "role", header: "Role", cell: (user) => HR_ROLE_OPTIONS.find(({ value }) => value === user.role)?.label ?? humanizeEnum(user.role) },
              { id: "status", header: "Account status", cell: (user) => <Badge color={user.status === "ACTIVE" ? "green" : "grey"}>{humanizeEnum(user.status)}</Badge> },
              { id: "product-status", header: "HR/Admin access", cell: (user) => humanizeEnum(user.product_status ?? "ACTIVE") },
              { id: "actions", header: "Actions", cell: (user) => {
                if (!manageableRoles.includes(user.role)) return "—";
                return <SpaceBetween direction="horizontal" size="xs">
                  <Button onClick={() => {
                    startAction();
                    setEditor({
                      mode: "edit", id: user.user_id, password: "", first_name: user.first_name,
                      last_name: user.last_name, email: user.email, role: user.role, status: user.status,
                      productStatus: user.product_status,
                    });
                  }}>Edit</Button>
                  {session?.canManageUserPasswords && <Button onClick={() => {
                    startAction();
                    setPasswordTarget({ id: user.user_id, label: user.email, newPassword: "", confirmPassword: "" });
                  }}>Change password</Button>}
                  {session?.userId !== user.user_id && <Button onClick={() => {
                    startAction();
                    setDeleteTarget({ id: user.user_id, label: user.email });
                  }}>Delete</Button>}
                </SpaceBetween>;
              } },
            ]}
          />,
        },
        {
          id: "audit", label: "Audit log",
          content: <Table<UserManagementAuditLog>
            className="hr-registry"
            ariaLabels={{ tableLabel: "HR/Admin user management audit log" }}
            trackBy="audit_id"
            header={<Header counter={`(${audit.data?.meta.total ?? 0})`}>User management audit log</Header>}
            filter={<ListFilters controls={auditControls} label="Search audit log" />}
            pagination={<ListPagination controls={auditControls} meta={audit.data?.meta} />}
            items={audit.data?.data ?? []}
            loading={audit.isPending}
            empty={audit.isError
              ? <Alert type="error" action={<Button onClick={() => void audit.refetch()}>Retry</Button>}>{audit.error.message}</Alert>
              : <Box textAlign="center" padding="m">No audit entries found.</Box>}
            columnDefinitions={[
              { id: "time", header: "Date", cell: (event) => formatDateTime(event.created_at) },
              { id: "actor", header: "Changed by", cell: (event) => event.actor_email },
              { id: "target", header: "User", cell: (event) => event.target_email },
              { id: "details", header: "Change", cell: (event) => event.details },
            ]}
          />,
        },
      ]} />
      <UserEditorModal product="HR_ADMIN" manageableRoles={manageableRoles} canChangeProductAccess={Boolean(access?.can_change_product_access)}
        editor={editor} visible={Boolean(editor)} errorMessage={error} loading={save.isPending}
        onDismiss={() => setEditor(null)} onSubmit={(draft) => save.mutate(draft)} />
      <DeleteUserModal target={deleteTarget} errorMessage={error} loading={remove.isPending}
        onDismiss={() => setDeleteTarget(null)} onDelete={() => deleteTarget && remove.mutate(deleteTarget.id)} />
      <PasswordChangeModal target={passwordTarget} errorMessage={error} loading={reset.isPending}
        onDismiss={() => setPasswordTarget(null)} onSubmit={(target) => {
          if (target.newPassword !== target.confirmPassword) {
            setError("The passwords must match.");
            return;
          }
          reset.mutate(target);
        }} />
    </ContentLayout>
  );
}
