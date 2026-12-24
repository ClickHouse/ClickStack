import Link from 'next/link';
import router from 'next/router';
import { formatDistanceToNow } from 'date-fns';
import { SavedSearchListApiResponse } from '@hyperdx/common-utils/dist/types';
import {
  Anchor,
  Breadcrumbs,
  Button,
  Group,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconTags } from '@tabler/icons-react';

import { ContactSupportText } from '@/components/ContactSupportText';
import { FavoriteButton } from '@/components/FavoriteButton';
import ResourceTerraformPopover from '@/components/Iac/ResourceTerraformPopover';
import { InlineNameInput } from '@/components/InlineNameInput/InlineNameInput';
import { getStoredLanguage } from '@/components/SearchInput/SearchWhereInput';
import SearchPageActionBar from '@/components/SearchPageActionBar';
import { Tags } from '@/components/Tags';
import { useDeleteSavedSearch, useUpdateSavedSearch } from '@/savedSearch';
import { SearchConfig } from '@/types';
import { FormatTime } from '@/useFormatTime';

type SavedSearchHeaderProps = {
  savedSearch: SavedSearchListApiResponse;
  /** The search in the URL. A tag edit saves it along with the tags. */
  searchedConfig: SearchConfig;
  onSaveAsNew: () => void;
};

/** Breadcrumbs, name, and actions shown above the form on a saved search. */
export function SavedSearchHeader({
  savedSearch,
  searchedConfig,
  onSaveAsNew,
}: SavedSearchHeaderProps) {
  const updateSavedSearch = useUpdateSavedSearch();
  const deleteSavedSearch = useDeleteSavedSearch();

  const handleUpdateTags = (newTags: string[]) => {
    if (savedSearch?.id) {
      updateSavedSearch.mutate(
        {
          id: savedSearch.id,
          name: savedSearch.name,
          select: searchedConfig.select ?? '',
          where: searchedConfig.where ?? '',
          whereLanguage:
            searchedConfig.whereLanguage ?? getStoredLanguage() ?? 'lucene',
          source: searchedConfig.source ?? '',
          orderBy: searchedConfig.orderBy ?? '',
          filters: searchedConfig.filters ?? [],
          tags: newTags,
        },
        {
          onSuccess: () => {
            notifications.show({
              color: 'green',
              message: 'Tags updated successfully',
            });
          },
          onError: () => {
            notifications.show({
              color: 'red',
              message: (
                <>
                  An error occurred. <ContactSupportText />
                </>
              ),
            });
          },
        },
      );
    }
  };

  return (
    <Stack mt="xs" mx="xs" gap="xs">
      <Group justify="space-between">
        <Breadcrumbs fz="sm">
          <Anchor component={Link} href="/search/list" fz="sm" c="dimmed">
            Saved Searches
          </Anchor>
          <Text fz="sm" c="dimmed" maw={400} truncate="end">
            {savedSearch.name}
          </Text>
        </Breadcrumbs>
        <Text size="xs" c="dimmed">
          {savedSearch.createdBy && (
            <span>
              Created by{' '}
              {savedSearch.createdBy.name || savedSearch.createdBy.email}.{' '}
            </span>
          )}
          {savedSearch.updatedAt && (
            <Tooltip
              label={
                <>
                  <FormatTime value={savedSearch.updatedAt} format="short" />
                  {savedSearch.updatedBy
                    ? ` by ${
                        savedSearch.updatedBy.name ||
                        savedSearch.updatedBy.email
                      }`
                    : ''}
                </>
              }
            >
              <span>{`Updated ${formatDistanceToNow(
                new Date(savedSearch.updatedAt),
                { addSuffix: true },
              )}.`}</span>
            </Tooltip>
          )}
        </Text>
      </Group>
      <Group justify="space-between" align="flex-end">
        <InlineNameInput
          key={savedSearch.id}
          value={savedSearch.name ?? ''}
          placeholder="Untitled search"
          aria-label="Saved search name"
          size="md"
          headingLevel={3}
          data-testid="saved-search-name"
          onCommit={editedName =>
            updateSavedSearch
              .mutateAsync({
                id: savedSearch.id,
                name: editedName,
              })
              .catch(error => {
                notifications.show({
                  color: 'red',
                  title: 'Unable to save search',
                  message:
                    error instanceof Error
                      ? error.message.slice(0, 100)
                      : 'An error occurred while renaming your saved search.',
                });
                throw error;
              })
          }
        />

        <Group gap="xs">
          <FavoriteButton
            resourceType="savedSearch"
            resourceId={savedSearch.id}
            variant="secondary"
            size="input-xs"
          />
          <Tags
            allowCreate
            values={savedSearch.tags || []}
            onChange={handleUpdateTags}
          >
            <Button
              data-testid="tags-button"
              variant="secondary"
              size="xs"
              px="xs"
              style={{ flexShrink: 0 }}
            >
              <IconTags size={14} className="me-1" />
              {savedSearch.tags?.length || 0}{' '}
              {savedSearch.tags?.length === 1 ? 'tag' : 'tags'}
            </Button>
          </Tags>

          <ResourceTerraformPopover
            resource={{
              type: 'saved_search',
              id: savedSearch.id,
              name: savedSearch.name,
            }}
          />

          <SearchPageActionBar
            onClickDeleteSavedSearch={() => {
              deleteSavedSearch.mutate(savedSearch?.id ?? '', {
                onSuccess: () => {
                  router.push('/search/list');
                },
              });
            }}
            onClickSaveAsNew={onSaveAsNew}
          />
        </Group>
      </Group>
    </Stack>
  );
}
