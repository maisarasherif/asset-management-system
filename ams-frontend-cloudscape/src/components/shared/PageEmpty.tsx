import {
  Box,
  Container,
  Header,
  SpaceBetween,
} from "@cloudscape-design/components";
import type { ReactNode } from "react";

interface PageEmptyProps {
  title: string;
  description: string;
  action?: ReactNode;
  embedded?: boolean;
}

export function PageEmpty({ action, description, embedded = false, title }: PageEmptyProps) {
  const content = (
    <Box padding="l" textAlign="center">
      <SpaceBetween direction="vertical" size="m">
        {embedded ? <Box variant="h3">{title}</Box> : <Header variant="h2">{title}</Header>}
        <Box color="text-body-secondary">{description}</Box>
        {action}
      </SpaceBetween>
    </Box>
  );
  return embedded ? content : <Container>{content}</Container>;
}
