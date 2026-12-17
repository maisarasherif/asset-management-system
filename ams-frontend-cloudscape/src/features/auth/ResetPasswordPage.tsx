import {
  Alert,
  Box,
  Button,
  Container,
  Form,
  FormField,
  Header,
  Input,
  SpaceBetween,
  Spinner,
} from "@cloudscape-design/components";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { RouterLink } from "../../components/shared/RouterLink";
import { checkPasswordResetLink, resetPassword } from "../../lib/api/ams";
import { ApiError } from "../../lib/api/client";

function isInvalidResetLink(error: unknown) {
  return error instanceof ApiError && error.body !== null && typeof error.body === "object" &&
    "code" in error.body && error.body.code === "RESET_LINK_INVALID";
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  return <ResetPasswordForm key={token} token={token} />;
}

function ResetPasswordForm({ token }: { token: string }) {
  const navigate = useNavigate();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const linkCheck = useQuery({
    queryKey: ["password-reset-link", token],
    queryFn: async ({ signal }) => {
      // A valid link is HTTP 204; TanStack Query needs a defined success value.
      await checkPasswordResetLink(token, signal);
      return true;
    },
    enabled: Boolean(token),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const validationMessage = useMemo(() => {
    if (newPassword && newPassword.length < 12) return "New password must be at least 12 characters.";
    if (confirmPassword && newPassword !== confirmPassword) return "Password confirmation does not match.";
    return "";
  }, [confirmPassword, newPassword]);

  const mutation = useMutation({
    mutationFn: resetPassword,
    onSuccess: () => {
      navigate("/login", { replace: true });
    },
    onError: (error: Error) => {
      if (isInvalidResetLink(error)) {
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setErrorMessage(error.message);
      }
    },
  });
  const unusable = !token || isInvalidResetLink(linkCheck.error) || isInvalidResetLink(mutation.error);
  const canReset = !unusable && linkCheck.isSuccess;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    if (!canReset || mutation.isPending) return;
    if (validationMessage || !newPassword || !confirmPassword) {
      setErrorMessage(validationMessage || "Enter and confirm your new password.");
      return;
    }
    mutation.mutate({ token, new_password: newPassword });
  };

  return (
    <main className="auth-flow-page">
      <Container
        header={
          <Header description={canReset ? "Choose a new password for your AMS account." : undefined} variant="h1">
            {unusable ? "Reset link unavailable" : "Reset password"}
          </Header>
        }
      >
        {unusable ? (
          <Alert type="warning">This link is invalid or has expired.</Alert>
        ) : linkCheck.isError ? (
          <SpaceBetween size="m">
            <Alert type="error">We could not check your reset link. Please try again.</Alert>
            <Button onClick={() => void linkCheck.refetch()} loading={linkCheck.isFetching}>Try again</Button>
            <RouterLink to="/login">Back to login</RouterLink>
          </SpaceBetween>
        ) : !canReset ? (
          <SpaceBetween direction="horizontal" size="s" alignItems="center">
            <Spinner /> <span role="status">Checking your reset link...</span>
          </SpaceBetween>
        ) : (
          <form onSubmit={handleSubmit}>
            <Form
              actions={
                <Button
                  disabled={!newPassword || !confirmPassword || Boolean(validationMessage)}
                  formAction="submit"
                  loading={mutation.isPending}
                  variant="primary"
                >
                  Reset password
                </Button>
              }
            >
              <SpaceBetween direction="vertical" size="l">
                {errorMessage ? <Alert type="error">{errorMessage}</Alert> : null}
                {validationMessage ? <Alert type="info">{validationMessage}</Alert> : null}
                <FormField label="New password" stretch>
                  <Input
                    autoComplete="new-password"
                    type="password"
                    value={newPassword}
                    onChange={({ detail }) => setNewPassword(detail.value)}
                  />
                </FormField>
                <FormField label="Confirm new password" stretch>
                  <Input
                    autoComplete="new-password"
                    type="password"
                    value={confirmPassword}
                    onChange={({ detail }) => setConfirmPassword(detail.value)}
                  />
                </FormField>
                <Box color="text-body-secondary">
                  <RouterLink to="/login">Back to login</RouterLink>
                </Box>
              </SpaceBetween>
            </Form>
          </form>
        )}
      </Container>
    </main>
  );
}
