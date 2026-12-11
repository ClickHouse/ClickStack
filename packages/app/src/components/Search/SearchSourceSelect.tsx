import { useCallback, useMemo, useState } from 'react';
import router from 'next/router';
import { Control, FieldValues, Path } from 'react-hook-form';
import { TSource } from '@hyperdx/common-utils/dist/types';

import SourceSchemaPreview, {
  isSourceSchemaPreviewEnabled,
} from '@/components/SourceSchemaPreview';
import { SourceSelectControlled } from '@/components/SourceSelect';
import { IS_LOCAL_MODE } from '@/config';

import { NewSourceModal, SourceEditModal } from './SearchSourceModals';
import { ALLOWED_SOURCE_KINDS } from './utils';

type SearchSourceSelectProps<T extends FieldValues> = {
  control: Control<T>;
  name: Path<T>;
  /** Remounts the select when the page moves to another saved search. */
  savedSearchId: string | null;
  /** The source picked in the form. */
  sourceId: string | undefined;
  source: TSource | undefined;
  isCompact: boolean;
  /** Called with a source the user created from the select's menu. */
  onSourceCreated: (source: TSource) => void;
};

/**
 * The search form's source picker, with the dialogs its menu opens: schema
 * preview, new source, and (in local mode) edit source.
 */
export function SearchSourceSelect<T extends FieldValues>({
  control,
  name,
  savedSearchId,
  sourceId,
  source,
  isCompact,
  onSourceCreated,
}: SearchSourceSelectProps<T>) {
  const [isEditOpen, setIsEditOpen] = useState(false); // Used in local mode
  const [isNewSourceOpen, setIsNewSourceOpen] = useState(false);
  const [isSchemaPreviewOpen, setIsSchemaPreviewOpen] = useState(false);

  const openNewSource = useCallback(() => setIsNewSourceOpen(true), []);
  const closeNewSource = useCallback(() => setIsNewSourceOpen(false), []);
  const closeEdit = useCallback(() => setIsEditOpen(false), []);

  // `Edit source` (singular): operate on the currently selected source.
  // Local mode opens the inline edit modal seeded with the picked source;
  // non-local uses a hard navigation so the page's `useQueryStates`
  // (source/where/select/whereLanguage/filters/orderBy) can't merge
  // stale /search state into the destination URL, and so
  // `router.basePath` is correctly prepended for the /clickstack build.
  const onEditCurrentSource = useCallback(() => {
    if (IS_LOCAL_MODE) {
      setIsEditOpen(true);
      return;
    }
    if (sourceId) {
      window.location.assign(`${router.basePath}/team#source-${sourceId}`);
    } else {
      window.location.assign(`${router.basePath}/team`);
    }
  }, [sourceId]);

  // `Manage sources`: open the all-sources list view. Only wired in
  // non-local mode; local has no list-view surface so the menu item
  // hides itself when this prop is undefined. We use `window.location`
  // for a hard navigation instead of `router.push` so the page's
  // `useQueryStates` (source/where/select/whereLanguage/filters/orderBy)
  // can't restore its state into the new URL during the client-side
  // transition, and so `router.basePath` is correctly prepended for
  // the /clickstack build.
  const onManageSources = useMemo(() => {
    if (IS_LOCAL_MODE) return undefined;
    return () => {
      window.location.assign(`${router.basePath}/team`);
    };
  }, []);

  const onNewSourceCreate = useCallback(
    (newSource: TSource) => {
      onSourceCreated(newSource);
      closeNewSource();
    },
    [onSourceCreated, closeNewSource],
  );

  return (
    <>
      <SourceSelectControlled
        key={`${savedSearchId}`}
        size="xs"
        control={control}
        name={name}
        onCreate={openNewSource}
        onEdit={onEditCurrentSource}
        onManageSources={onManageSources}
        onSchemaPreview={() => setIsSchemaPreviewOpen(true)}
        isSchemaPreviewEnabled={isSourceSchemaPreviewEnabled(source)}
        allowedSourceKinds={ALLOWED_SOURCE_KINDS}
        data-testid="source-selector"
        style={
          isCompact ? { flex: '1 1 140px', minWidth: 0 } : { minWidth: 150 }
        }
      />
      <SourceSchemaPreview
        source={source}
        controlled
        open={isSchemaPreviewOpen}
        onClose={() => setIsSchemaPreviewOpen(false)}
      />
      <SourceEditModal
        opened={isEditOpen}
        onClose={closeEdit}
        inputSource={sourceId}
      />
      <NewSourceModal
        opened={isNewSourceOpen}
        onClose={closeNewSource}
        onCreate={onNewSourceCreate}
      />
    </>
  );
}
