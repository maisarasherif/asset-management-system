import {
  Alert, Box, Button, FormField, Input, Modal, SpaceBetween, type SelectProps,
} from "@cloudscape-design/components";
import { useEffect, useMemo, useState } from "react";
import { Select } from "../../components/shared/OptimizedSelect";
import type { ProductKey, Role, UserStatus } from "../../types/ams";
import { AMS_ROLE_OPTIONS, HR_ROLE_OPTIONS } from "./userRoleOptions";

export type UserEditor =
  | {
      mode: "create" | "edit";
      id?: string;
      first_name: string;
      last_name: string;
      email: string;
      password: string;
      role: Role;
      status: UserStatus;
    }
  | null;

export type DeleteUserTarget =
  | {
      id: string;
      label: string;
    }
  | null;

export type PasswordChangeTarget =
  | {
      id: string;
      label: string;
      newPassword: string;
      confirmPassword: string;
    }
  | null;

const USER_STATUS_OPTIONS: SelectProps.Option[] = [
  { label: "Active", value: "ACTIVE" },
  { label: "Suspended", value: "SUSPENDED" },
];

export function UserEditorModal({
  editor,
  visible,
  errorMessage,
  loading,
  canManageSuperAdmins,
  product = "AMS",
  onDismiss,
  onSubmit,
}: {
  editor: UserEditor;
  visible: boolean;
  errorMessage: string;
  loading: boolean;
  canManageSuperAdmins: boolean;
  product?: ProductKey;
  onDismiss: () => void;
  onSubmit: (editor: NonNullable<UserEditor>) => void;
}) {
  const [draft, setDraft] = useState<UserEditor>(editor);

  useEffect(() => {
    setDraft(editor);
  }, [editor]);

  const productRoles = product === "HR_ADMIN" ? HR_ROLE_OPTIONS : AMS_ROLE_OPTIONS;
  const roleOptions = canManageSuperAdmins
    ? productRoles
    : productRoles.filter((option) => option.value !== "ADMIN" && option.value !== "SUPER_ADMIN");
  const selectedRoleOption =
    roleOptions.find((option) => option.value === draft?.role) ?? roleOptions[0];
  const selectedStatusOption =
    USER_STATUS_OPTIONS.find((option) => option.value === draft?.status) ??
    USER_STATUS_OPTIONS[0];

  return (
    <Modal
      visible={visible}
      header={draft?.mode === "edit" ? "Edit user" : "Create user"}
      onDismiss={onDismiss}
      footer={
        <SpaceBetween direction="horizontal" size="xs">
          <Button onClick={onDismiss}>Cancel</Button>
          <Button loading={loading} variant="primary" onClick={() => draft && onSubmit(draft)}>
            {draft?.mode === "edit" ? "Save changes" : "Create user"}
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween direction="vertical" size="l">
        {errorMessage ? <Alert type="error">{errorMessage}</Alert> : null}
        <FormField label="First name">
          <Input
            ariaLabel="First name"
            value={draft?.first_name || ""}
            onChange={({ detail }) =>
              setDraft((current) => current && { ...current, first_name: detail.value })
            }
          />
        </FormField>
        <FormField label="Last name">
          <Input
            ariaLabel="Last name"
            value={draft?.last_name || ""}
            onChange={({ detail }) =>
              setDraft((current) => current && { ...current, last_name: detail.value })
            }
          />
        </FormField>
        <FormField label="Email">
          <Input
            ariaLabel="Email"
            type="email"
            value={draft?.email || ""}
            onChange={({ detail }) =>
              setDraft((current) => current && { ...current, email: detail.value })
            }
          />
        </FormField>
        {draft?.mode === "create" ? (
          <FormField label="Temporary password">
            <Input
              ariaLabel="Temporary password"
              type="password"
              value={draft.password}
              onChange={({ detail }) =>
                setDraft((current) => current && { ...current, password: detail.value })
              }
            />
          </FormField>
        ) : null}
        <FormField label="Role">
          <Select
            ariaLabel="Role"
            options={roleOptions}
            selectedOption={selectedRoleOption}
            onChange={({ detail }) =>
              setDraft(
                (current) =>
                  current && { ...current, role: (detail.selectedOption.value as Role) || "USER" }
              )
            }
          />
        </FormField>
        <FormField label="Status">
          <Select
            ariaLabel="Status"
            options={USER_STATUS_OPTIONS}
            selectedOption={selectedStatusOption}
            onChange={({ detail }) =>
              setDraft(
                (current) =>
                  current && {
                    ...current,
                    status: (detail.selectedOption.value as UserStatus) || "ACTIVE",
                  }
              )
            }
          />
        </FormField>
      </SpaceBetween>
    </Modal>
  );
}

type PasswordChangeModalProps = {
  errorMessage: string;
  loading: boolean;
  onDismiss: () => void;
  onSubmit: (target: NonNullable<PasswordChangeTarget>) => void;
  target: PasswordChangeTarget;
};

export function PasswordChangeModal({
  errorMessage,
  loading,
  onDismiss,
  onSubmit,
  target,
}: PasswordChangeModalProps) {
  const [draft, setDraft] = useState<PasswordChangeTarget>(target);

  useEffect(() => {
    setDraft(target);
  }, [target]);

  const footer = useMemo(
    () => (
      <SpaceBetween direction="horizontal" size="xs">
        <Button onClick={onDismiss}>Cancel</Button>
        <Button loading={loading} variant="primary" onClick={() => draft && onSubmit(draft)}>
          Change password
        </Button>
      </SpaceBetween>
    ),
    [draft, loading, onDismiss, onSubmit]
  );

  return (
    <Modal visible={Boolean(target)} header="Change user password" onDismiss={onDismiss} footer={footer}>
      <SpaceBetween direction="vertical" size="m">
        {errorMessage ? <Alert type="error">{errorMessage}</Alert> : null}
        <Box>
          Set a new password for{" "}
          <Box display="inline" fontWeight="bold">
            {target?.label || "this user"}
          </Box>
          .
        </Box>
        <FormField label="New password">
          <Input
            type="password"
            value={draft?.newPassword || ""}
            onChange={({ detail }) =>
              setDraft((current) => current && { ...current, newPassword: detail.value })
            }
          />
        </FormField>
        <FormField label="Confirm new password">
          <Input
            type="password"
            value={draft?.confirmPassword || ""}
            onChange={({ detail }) =>
              setDraft((current) => current && { ...current, confirmPassword: detail.value })
            }
          />
        </FormField>
      </SpaceBetween>
    </Modal>
  );
}

type DeleteUserModalProps = {
  errorMessage: string;
  loading: boolean;
  onDelete: () => void;
  onDismiss: () => void;
  target: DeleteUserTarget;
};

export function DeleteUserModal({
  errorMessage,
  loading,
  onDelete,
  onDismiss,
  target,
}: DeleteUserModalProps) {
  const footer = useMemo(
    () => (
      <SpaceBetween direction="horizontal" size="xs">
        <Button onClick={onDismiss}>Cancel</Button>
        <Button loading={loading} variant="primary" onClick={onDelete}>
          Delete
        </Button>
      </SpaceBetween>
    ),
    [loading, onDelete, onDismiss]
  );

  return (
    <Modal visible={Boolean(target)} header="Delete user" onDismiss={onDismiss} footer={footer}>
      <SpaceBetween direction="vertical" size="m">
        {errorMessage ? <Alert type="error">{errorMessage}</Alert> : null}
        <Alert type="warning">
          Deleting a user removes their login access.
        </Alert>
        <Box>
          Delete{" "}
          <Box display="inline" fontWeight="bold">
            {target?.label || "this user"}
          </Box>
          ?
        </Box>
      </SpaceBetween>
    </Modal>
  );
}
