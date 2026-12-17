import { useMemo } from 'react';
import Head from 'next/head';
import { Avatar, Spacer, Title } from '@clickhouse/click-ui';
import {
  Anchor,
  Card,
  Container,
  Group,
  Loader,
  Stack,
  Text,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';

import { useBrandDisplayName, usePageTitle } from '@/brand';

interface AshbyJob {
  id: string;
  title: string;
  jobUrl: string;
  location: string;
  isListed: boolean;
}

interface AshbyResponse {
  jobs: AshbyJob[];
}

interface GitHubCommit {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: {
      name: string;
      date: string;
    };
  };
  author: {
    login: string;
    avatar_url: string;
  } | null;
}

const GITHUB_COMMITS_URL =
  'https://api.github.com/repos/ClickHouse/ClickStack/commits?sha=main&per_page=50';

const ASHBY_API_URL =
  'https://api.ashbyhq.com/posting-api/job-board/clickhouse';

const FILTER_PATTERN = /hyperdx|clickstack/i;

function useRecentCommits() {
  return useQuery<GitHubCommit[]>({
    queryKey: ['github-commits'],
    queryFn: async () => {
      const res = await fetch(GITHUB_COMMITS_URL);
      if (!res.ok) {
        throw new Error('Failed to fetch commits');
      }
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
}

function useAshbyJobs() {
  return useQuery<AshbyResponse>({
    queryKey: ['ashby-jobs'],
    queryFn: async () => {
      const res = await fetch(ASHBY_API_URL);
      if (!res.ok) {
        throw new Error('Failed to fetch job listings');
      }
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
}

export default function CareersPage() {
  const brandName = useBrandDisplayName();
  const title = usePageTitle('Careers');
  const { data: commitsData, isLoading: commitsLoading } = useRecentCommits();
  const { data, isLoading, isError } = useAshbyJobs();

  const filteredJobs = useMemo(() => {
    if (!data?.jobs) return [];
    return data.jobs.filter(
      job => job.isListed && FILTER_PATTERN.test(job.title),
    );
  }, [data]);

  return (
    <Container size="md" py="xl">
      <Head>
        <title>{title}</title>
      </Head>
      <Stack gap="lg">
        <Title type="h1" family="brand" size="md">
          ClickHouse Careers: Help Build the Future of Observability
        </Title>
        <Text c="dimmed">
          Join us to build {brandName} at ClickHouse, scaling a high performance
          observability platform that ingests and queries petabytes of telemetry
          across metrics, logs, and traces.
          <br />
          <br />
          Open positions are listed below.
        </Text>

        {isLoading && <Loader />}

        {isError && (
          <Text c="red">
            Unable to load job listings. Please try again later.
          </Text>
        )}

        {!isLoading && !isError && filteredJobs.length === 0 && (
          <Text c="dimmed">
            No open positions at the moment. Check back soon!
          </Text>
        )}

        {filteredJobs.map(job => (
          <Anchor
            key={job.id}
            href={job.jobUrl}
            target="_blank"
            rel="noopener noreferrer"
            underline="never"
          >
            <Card withBorder padding="lg" style={{ cursor: 'pointer' }}>
              <div>
                <Text
                  fw={600}
                  size="lg"
                  c="var(--mantine-primary-color-light-color)"
                >
                  {job.title}
                </Text>
                <Text c="dimmed" size="sm">
                  {job.location}
                </Text>
              </div>
            </Card>
          </Anchor>
        ))}

        <Spacer size="sm" />
        <Title type="h3" size="xl">
          Recent Activity
        </Title>
        <Text c="dimmed" size="sm">
          See what types of problems our team (and community) have been working
          on lately.
        </Text>

        {commitsLoading && <Loader size="sm" />}

        {commitsData?.map(commit => {
          const authorName = commit.author?.login ?? commit.commit.author.name;

          return (
            <Anchor
              key={commit.sha}
              href={commit.html_url}
              target="_blank"
              rel="noopener noreferrer"
              underline="never"
            >
              <Card withBorder padding="sm" style={{ cursor: 'pointer' }}>
                <Group gap="sm" wrap="nowrap">
                  <Avatar
                    src={commit.author?.avatar_url}
                    text={authorName}
                    style={{ flexShrink: 0 }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <Text size="sm" truncate>
                      {commit.commit.message.split('\n')[0]}
                    </Text>
                    <Group gap="xs">
                      <Text c="dimmed" size="xs">
                        {authorName}
                      </Text>
                      <Text c="dimmed" size="xs">
                        {new Date(
                          commit.commit.author.date,
                        ).toLocaleDateString()}
                      </Text>
                    </Group>
                  </div>
                </Group>
              </Card>
            </Anchor>
          );
        })}
      </Stack>
    </Container>
  );
}
