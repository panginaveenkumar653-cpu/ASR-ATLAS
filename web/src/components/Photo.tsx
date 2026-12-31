import { usePhotoLink } from './usePhotoLink'
import Value, { DateText } from './Value'

export default function Photo({ photo }: { photo: { id: string; takenAt: string | null; viewpoint: string | null } }) {
  const { url, hasFailed, onLoad, onError, retry } = usePhotoLink(photo.id)
  return (
    <figure className="w-36">
      {url ? <img src={url} alt={`Taken from ${photo.viewpoint ?? 'a viewpoint that is not recorded'}`} className="h-28 w-full rounded bg-ground object-cover" onLoad={onLoad} onError={onError} />
        : hasFailed ? (
          <div className="grid h-28 place-content-center gap-1 rounded border border-line p-2 text-center text-sm">
            Photo not available
            <button type="button" className="btn" onClick={retry}>Retry</button>
          </div>
        ) : <div role="status" className="grid h-28 place-content-center rounded bg-ground text-sm">Loading photo</div>}
      <figcaption className="text-xs text-muted"><Value>{photo.viewpoint}</Value>, <DateText value={photo.takenAt} /></figcaption>
    </figure>
  )
}
