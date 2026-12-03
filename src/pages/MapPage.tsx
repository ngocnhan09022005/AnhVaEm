import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { Link, useNavigate } from 'react-router'
import useAuth from '../hooks/useAuth'
import { getAcceptedContacts, getContactLabel } from '../lib/chat'
import { supabase } from '../lib/supabase'
import type { ChatContact } from '../types/chat'
import type { LocationRow } from '../types/location'

setWorkerUrl(maplibreWorkerUrl)

const locationFields =
  'user_id, latitude, longitude, accuracy_m, heading, speed_mps, is_sharing, updated_at'
const minimumWriteInterval = 15_000
const mapStyleUrl =
  import.meta.env.VITE_MAP_STYLE_URL?.trim() ||
  'https://demotiles.maplibre.org/globe.json'

type RealtimeLocationPayload = {
  eventType: string
  new: LocationRow
  old: Partial<LocationRow>
}

type LocationShareRow = {
  is_sharing: boolean
  user_id: string
}

type RealtimeSharePayload = {
  eventType: string
  new: LocationShareRow
  old: Partial<LocationShareRow>
}

type TrackingState = 'idle' | 'requesting' | 'tracking' | 'denied' | 'error'

function MapPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const userId = user?.id
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef(new Map<string, Marker>())
  const watchIdRef = useRef<number | null>(null)
  const shareIntentRef = useRef(false)
  const shareControlTouchedRef = useRef(false)
  const isWritingRef = useRef(false)
  const pendingPositionRef = useRef<GeolocationPosition | null>(null)
  const writeTimerRef = useRef<number | null>(null)
  const lastWriteAtRef = useRef(0)
  const pendingDisableRef = useRef(false)
  const shareWasPersistedRef = useRef(false)
  const latestPositionRef = useRef<GeolocationPosition | null>(null)
  const didCenterOnCurrentRef = useRef(false)
  const didInitialFitRef = useRef(false)
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState<string | null>(null)
  const [contacts, setContacts] = useState<ChatContact[]>([])
  const [locations, setLocations] = useState<LocationRow[]>([])
  const [sharingByUser, setSharingByUser] = useState<Map<string, boolean>>(
    new Map(),
  )
  const [myLocation, setMyLocation] = useState<LocationRow | null>(null)
  const [shareRequested, setShareRequested] = useState(false)
  const [isSharing, setIsSharing] = useState(false)
  const [trackingState, setTrackingState] = useState<TrackingState>('idle')
  const [locationError, setLocationError] = useState<string | null>(null)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const [isOnline, setIsOnline] = useState(true)
  const [realtimeConnected, setRealtimeConnected] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  const [initialLoaded, setInitialLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadRetry, setLoadRetry] = useState(0)

  const contactsById = useMemo(
    () => new Map(contacts.map((contact) => [contact.id, contact] as const)),
    [contacts],
  )

  const refreshLocations = useCallback(async () => {
    if (!supabase || !userId) return

    const [locationResult, shareResult] = await Promise.all([
      supabase.from('locations').select(locationFields),
      supabase.from('location_shares').select('user_id, is_sharing'),
    ])

    if (locationResult.error) throw locationResult.error
    if (shareResult.error) throw shareResult.error
    const rows = (locationResult.data ?? []) as unknown as LocationRow[]
    const shareRows = (shareResult.data ?? []) as unknown as LocationShareRow[]
    setLocations(rows)
    setSharingByUser(
      new Map(shareRows.map((row) => [row.user_id, row.is_sharing] as const)),
    )

    const ownLocation = rows.find((row) => row.user_id === userId) ?? null
    const ownShareStatus = shareRows.find((row) => row.user_id === userId)
    setMyLocation(ownLocation)
    setIsSharing(ownShareStatus?.is_sharing ?? ownLocation?.is_sharing ?? false)
  }, [userId])

  const persistSharingOff = useCallback(async () => {
    if (!supabase || !userId) return
    if (isWritingRef.current) {
      pendingDisableRef.current = true
      return
    }
    if (!navigator.onLine) {
      pendingDisableRef.current = true
      setSyncMessage('Đã tắt trên thiết bị này. Chờ mạng để đồng bộ thay đổi.')
      return
    }

    pendingDisableRef.current = false
    try {
      const { error: locationError } = await supabase
        .from('locations')
        .update({ is_sharing: false })
        .eq('user_id', userId)
        .eq('is_sharing', true)
      if (locationError) throw locationError

      const { data: currentShare, error: readShareError } = await supabase
        .from('location_shares')
        .select('is_sharing')
        .eq('user_id', userId)
        .maybeSingle()
      if (readShareError) throw readShareError

      if (currentShare?.is_sharing) {
        const { error: shareError } = await supabase
          .from('location_shares')
          .update({ is_sharing: false })
          .eq('user_id', userId)
          .eq('is_sharing', true)
        if (shareError) throw shareError
      } else if (!currentShare) {
        const { error: shareError } = await supabase
          .from('location_shares')
          .insert({ user_id: userId, is_sharing: false })
        if (shareError) throw shareError
      }

      shareWasPersistedRef.current = false
      setSharingByUser((current) => new Map(current).set(userId, false))
    } catch {
      pendingDisableRef.current = true
      setSyncMessage(
        'Chưa đồng bộ được thao tác tắt chia sẻ. Sẽ thử lại khi có mạng.',
      )
      return
    }

    setIsSharing(false)
    setSyncMessage(null)
    setLocations((current) =>
      current.map((row) =>
        row.user_id === userId ? { ...row, is_sharing: false } : row,
      ),
    )
    setMyLocation((current) =>
      current ? { ...current, is_sharing: false } : current,
    )
  }, [userId])

  const queuePositionWrite = useCallback(
    (position: GeolocationPosition) => {
      pendingPositionRef.current = position
      if (!supabase || !userId || !shareIntentRef.current) return
      if (!navigator.onLine) {
        setSyncMessage(
          'Đang ngoại tuyến. Vị trí sẽ đồng bộ khi có mạng trở lại.',
        )
        return
      }
      if (writeTimerRef.current !== null || isWritingRef.current) return

      const remaining = Math.max(
        0,
        minimumWriteInterval - (Date.now() - lastWriteAtRef.current),
      )
      writeTimerRef.current = window.setTimeout(() => {
        writeTimerRef.current = null
        const latestPosition = pendingPositionRef.current
        pendingPositionRef.current = null
        if (!latestPosition || !shareIntentRef.current) return

        const { coords } = latestPosition
        const measurements = getLocationMeasurements(coords)
        const row = {
          user_id: userId,
          latitude: coords.latitude,
          longitude: coords.longitude,
          ...measurements,
          is_sharing: true,
        }

        isWritingRef.current = true
        lastWriteAtRef.current = Date.now()
        void (async () => {
          try {
            if (!shareWasPersistedRef.current) {
              const { error: shareError } = await supabase
                .from('location_shares')
                .upsert(
                  { user_id: userId, is_sharing: true },
                  { onConflict: 'user_id' },
                )
              if (shareError) throw shareError
              shareWasPersistedRef.current = true
              setSharingByUser((current) => new Map(current).set(userId, true))
            }

            const { error } = await supabase
              .from('locations')
              .upsert(row, { onConflict: 'user_id' })
            if (error) throw error

            const savedLocation: LocationRow = {
              ...row,
              updated_at: new Date().toISOString(),
            }
            setIsSharing(true)
            setSyncMessage(null)
            setMyLocation(savedLocation)
            setLocations((current) => [
              ...current.filter((item) => item.user_id !== userId),
              savedLocation,
            ])
          } catch {
            setSyncMessage(
              'Không đồng bộ được vị trí. Kiểm tra mạng và thử lại.',
            )
          } finally {
            isWritingRef.current = false
            if (pendingDisableRef.current) {
              void persistSharingOff()
            } else if (pendingPositionRef.current && shareIntentRef.current) {
              queuePositionWrite(pendingPositionRef.current)
            }
          }
        })()
      }, remaining)
    },
    [persistSharingOff, userId],
  )

  const stopWatching = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    if (writeTimerRef.current !== null) {
      window.clearTimeout(writeTimerRef.current)
      writeTimerRef.current = null
    }
    pendingPositionRef.current = null
  }, [])

  const startWatching = useCallback(() => {
    if (!userId || watchIdRef.current !== null) return
    if (!supabase) {
      setLocationError('Hãy cấu hình Supabase trước khi chia sẻ vị trí.')
      return
    }
    if (!window.isSecureContext) {
      setLocationError('Chia sẻ vị trí cần HTTPS hoặc localhost.')
      setTrackingState('error')
      return
    }
    if (!navigator.geolocation) {
      setLocationError('Trình duyệt này chưa hỗ trợ lấy vị trí.')
      setTrackingState('error')
      return
    }

    shareIntentRef.current = true
    shareControlTouchedRef.current = true
    pendingDisableRef.current = false
    setShareRequested(true)
    setLocationError(null)
    setTrackingState('requesting')

    try {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          if (!shareIntentRef.current || !userId) return
          latestPositionRef.current = position
          setTrackingState('tracking')
          const { coords } = position
          const measurements = getLocationMeasurements(coords)
          const localLocation: LocationRow = {
            user_id: userId,
            latitude: coords.latitude,
            longitude: coords.longitude,
            ...measurements,
            is_sharing: true,
            updated_at: new Date().toISOString(),
          }
          setMyLocation(localLocation)
          setLocations((current) => [
            ...current.filter((row) => row.user_id !== userId),
            localLocation,
          ])

          if (!didCenterOnCurrentRef.current) {
            mapRef.current?.flyTo({
              center: [coords.longitude, coords.latitude],
              zoom: 15,
              essential: true,
            })
            didCenterOnCurrentRef.current = true
            didInitialFitRef.current = true
          }
          queuePositionWrite(position)
        },
        (error) => {
          if (!shareIntentRef.current) return
          setLocationError(getGeolocationError(error))
          setTrackingState(
            error.code === error.PERMISSION_DENIED ? 'denied' : 'error',
          )
          if (error.code === error.PERMISSION_DENIED) {
            shareIntentRef.current = false
            setShareRequested(false)
            setIsSharing(false)
            stopWatching()
            void persistSharingOff()
          }
        },
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
      )
    } catch {
      shareIntentRef.current = false
      setShareRequested(false)
      setTrackingState('error')
      setLocationError('Không thể bật theo dõi vị trí trên thiết bị này.')
    }
  }, [persistSharingOff, queuePositionWrite, stopWatching, userId])

  const stopSharing = useCallback(() => {
    shareControlTouchedRef.current = true
    shareIntentRef.current = false
    setShareRequested(false)
    setIsSharing(false)
    setTrackingState('idle')
    setLocationError(null)
    stopWatching()
    void persistSharingOff()
  }, [persistSharingOff, stopWatching])

  useEffect(() => {
    if (!mapContainerRef.current) return

    const map = new MapLibreMap({
      container: mapContainerRef.current,
      style: mapStyleUrl,
      center: [106.7, 10.77],
      zoom: 4.3,
      attributionControl: { compact: true },
    })
    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.on('load', () => {
      setMapReady(true)
      setMapError(null)
    })
    map.on('error', () => {
      if (!navigator.onLine) {
        setMapError('Mất mạng nên bản đồ nền chưa tải được.')
      } else if (!map.isStyleLoaded()) {
        setMapError('Không tải được bản đồ nền. Hãy thử tải lại trang.')
      }
    })

    const resizeObserver = new ResizeObserver(() => map.resize())
    resizeObserver.observe(mapContainerRef.current)

    return () => {
      resizeObserver.disconnect()
      for (const marker of markersRef.current.values()) marker.remove()
      markersRef.current.clear()
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(
    () => () => {
      shareIntentRef.current = false
      stopWatching()
    },
    [stopWatching],
  )

  useEffect(() => {
    if (!supabase || !userId) {
      setLoadError('Hãy cấu hình Supabase để xem vị trí đã chia sẻ.')
      setInitialLoading(false)
      setInitialLoaded(true)
      return
    }

    let active = true

    async function loadMapData() {
      setInitialLoading(true)
      setLoadError(null)
      try {
        const [acceptedContacts, locationResult, shareResult] =
          await Promise.all([
            getAcceptedContacts(userId),
            supabase.from('locations').select(locationFields),
            supabase.from('location_shares').select('user_id, is_sharing'),
          ])
        if (locationResult.error) throw locationResult.error
        if (shareResult.error) throw shareResult.error
        if (!active) return

        const rows = (locationResult.data ?? []) as unknown as LocationRow[]
        const shareRows = (shareResult.data ??
          []) as unknown as LocationShareRow[]
        const ownLocation = rows.find((row) => row.user_id === userId) ?? null
        const ownShareStatus = shareRows.find((row) => row.user_id === userId)
        const ownIsSharing =
          ownShareStatus?.is_sharing ?? ownLocation?.is_sharing ?? false
        setContacts(acceptedContacts)
        setLocations(rows)
        setSharingByUser(
          new Map(
            shareRows.map((row) => [row.user_id, row.is_sharing] as const),
          ),
        )
        setMyLocation(ownLocation)
        if (!shareControlTouchedRef.current) {
          setIsSharing(ownIsSharing)
          setShareRequested(ownIsSharing)
          shareIntentRef.current = ownIsSharing
          shareWasPersistedRef.current = ownIsSharing
          if (!ownIsSharing && watchIdRef.current !== null) stopWatching()
        }
      } catch {
        if (active) {
          setLoadError(
            'Không tải được vị trí. Hãy kiểm tra mạng và các migration Supabase.',
          )
        }
      } finally {
        if (active) {
          setInitialLoading(false)
          setInitialLoaded(true)
        }
      }
    }

    void loadMapData()
    return () => {
      active = false
    }
  }, [loadRetry, stopWatching, userId])

  useEffect(() => {
    if (!initialLoaded || !shareRequested) return
    startWatching()
  }, [initialLoaded, shareRequested, startWatching])

  useEffect(() => {
    if (!supabase || !userId) return

    const channel = supabase
      .channel(`locations:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'locations' },
        (payload) => {
          const change = payload as unknown as RealtimeLocationPayload
          if (change.eventType === 'DELETE') {
            const deletedUserId = change.old.user_id
            if (!deletedUserId) return
            setLocations((current) =>
              current.filter((row) => row.user_id !== deletedUserId),
            )
            return
          }

          const row = change.new
          if (!row.user_id) return
          if (row.user_id === userId) {
            setMyLocation(row)
          }
          setLocations((current) => {
            if (!row.is_sharing && row.user_id !== userId) {
              return current.filter((item) => item.user_id !== row.user_id)
            }
            return [
              ...current.filter((item) => item.user_id !== row.user_id),
              row,
            ]
          })
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'location_shares' },
        (payload) => {
          const change = payload as unknown as RealtimeSharePayload
          if (change.eventType === 'DELETE') {
            const deletedUserId = change.old.user_id
            if (!deletedUserId) return
            setSharingByUser((current) => {
              const updated = new Map(current)
              updated.delete(deletedUserId)
              return updated
            })
            setLocations((current) =>
              current.filter((row) => row.user_id !== deletedUserId),
            )
            return
          }

          const status = change.new
          if (!status.user_id) return
          setSharingByUser((current) =>
            new Map(current).set(status.user_id, status.is_sharing),
          )

          if (status.user_id === userId) {
            shareControlTouchedRef.current = true
            shareWasPersistedRef.current = status.is_sharing
            shareIntentRef.current = status.is_sharing
            setShareRequested(status.is_sharing)
            setIsSharing(status.is_sharing)
            if (!status.is_sharing) {
              setMyLocation((current) =>
                current ? { ...current, is_sharing: false } : current,
              )
              stopWatching()
              if (isWritingRef.current) pendingDisableRef.current = true
            }
          } else if (!status.is_sharing) {
            setLocations((current) =>
              current.filter((row) => row.user_id !== status.user_id),
            )
          } else {
            void refreshLocations().catch(() => {
              setSyncMessage('Không thể làm mới vị trí. Kiểm tra kết nối mạng.')
            })
          }
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeConnected(true)
          void refreshLocations().catch(() => {
            setSyncMessage('Không thể làm mới vị trí. Kiểm tra kết nối mạng.')
          })
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeConnected(false)
        }
      })

    return () => {
      void supabase.removeChannel(channel)
      setRealtimeConnected(false)
    }
  }, [refreshLocations, stopWatching, userId])

  useEffect(() => {
    if (!userId) return
    const pollTimer = window.setInterval(() => {
      if (navigator.onLine) {
        void refreshLocations().catch(() => {
          setSyncMessage('Không thể làm mới vị trí. Kiểm tra kết nối mạng.')
        })
      }
    }, 30_000)

    return () => window.clearInterval(pollTimer)
  }, [refreshLocations, userId])

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true)
      setSyncMessage(null)
      setMapError(null)
      mapRef.current?.setStyle(mapStyleUrl)
      setLoadRetry((current) => current + 1)
      if (pendingDisableRef.current) {
        void persistSharingOff()
      } else if (shareIntentRef.current && latestPositionRef.current) {
        queuePositionWrite(latestPositionRef.current)
      }
      void refreshLocations().catch(() => {
        setSyncMessage('Không thể làm mới vị trí. Kiểm tra kết nối mạng.')
      })
    }
    const handleOffline = () => {
      setIsOnline(false)
      setSyncMessage('Mất mạng. Vị trí sẽ đồng bộ khi kết nối trở lại.')
    }

    setIsOnline(navigator.onLine)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [persistSharingOff, queuePositionWrite, refreshLocations])

  const renderLocations = useMemo(() => {
    const own = myLocation
    const connectedLocations = locations.filter(
      (row) =>
        row.user_id !== userId &&
        row.is_sharing &&
        sharingByUser.get(row.user_id) !== false &&
        contactsById.has(row.user_id),
    )
    if (own && !connectedLocations.some((row) => row.user_id === own.user_id)) {
      return [...connectedLocations, own]
    }
    return connectedLocations
  }, [contactsById, locations, myLocation, sharingByUser, userId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return

    const visibleIds = new Set(
      renderLocations.map((location) => location.user_id),
    )
    for (const [userIdForMarker, marker] of markersRef.current) {
      if (!visibleIds.has(userIdForMarker)) {
        marker.remove()
        markersRef.current.delete(userIdForMarker)
      }
    }

    for (const location of renderLocations) {
      const isSelf = location.user_id === userId
      const contact = contactsById.get(location.user_id)
      const name = isSelf
        ? 'Bạn'
        : contact
          ? getContactLabel(contact)
          : 'Bạn bè'
      const element = createMarkerElement(
        name,
        contact?.avatar_url ?? null,
        isSelf,
        !isSelf && contact
          ? () => navigate(`/people/${contact.id}`)
          : undefined,
      )
      const marker = markersRef.current.get(location.user_id)
      if (marker) {
        marker.setLngLat([location.longitude, location.latitude])
        const currentElement = marker.getElement()
        currentElement.title = element.title
        currentElement.setAttribute(
          'aria-label',
          element.getAttribute('aria-label') ?? '',
        )
        currentElement.classList.toggle('is-self', isSelf)
        if (
          currentElement.dataset.name !== element.dataset.name ||
          currentElement.dataset.avatarUrl !== element.dataset.avatarUrl
        ) {
          currentElement.dataset.name = element.dataset.name
          currentElement.dataset.avatarUrl = element.dataset.avatarUrl
          currentElement.replaceChildren(...Array.from(element.childNodes))
        }
      } else {
        markersRef.current.set(
          location.user_id,
          new Marker({ element, anchor: 'bottom' })
            .setLngLat([location.longitude, location.latitude])
            .addTo(map),
        )
      }
    }
  }, [contactsById, mapReady, navigate, renderLocations, userId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady || !initialLoaded || didInitialFitRef.current) return
    if (renderLocations.length === 0) return

    didInitialFitRef.current = true
    if (renderLocations.length === 1) {
      const [location] = renderLocations
      map.flyTo({
        center: [location.longitude, location.latitude],
        zoom: 13,
        essential: true,
      })
      return
    }

    const bounds = renderLocations.reduce(
      (currentBounds, location) =>
        currentBounds.extend([location.longitude, location.latitude]),
      new LngLatBounds(),
    )
    map.fitBounds(bounds, { padding: 72, maxZoom: 13, duration: 600 })
  }, [initialLoaded, mapReady, renderLocations])

  function handleToggleSharing() {
    if (shareRequested || isSharing) {
      stopSharing()
      return
    }
    startWatching()
  }

  function handleCenterOnMe() {
    const current = latestPositionRef.current
    const location = current
      ? {
          latitude: current.coords.latitude,
          longitude: current.coords.longitude,
        }
      : myLocation
    if (!location) {
      setLocationError('Bật chia sẻ vị trí để tìm vị trí hiện tại của bạn.')
      return
    }
    mapRef.current?.flyTo({
      center: [location.longitude, location.latitude],
      zoom: 15,
      essential: true,
    })
  }

  const activeFriendCount = renderLocations.filter(
    (location) => location.user_id !== userId,
  ).length

  return (
    <section className="map-page">
      <header className="map-page-heading">
        <div>
          <p className="page-eyebrow">Cùng một nhịp</p>
          <h1 className="page-title">Bản đồ</h1>
        </div>
        <span className="map-live-pill">
          <span
            className={`map-live-dot${realtimeConnected ? ' is-live' : ''}`}
          />
          {realtimeConnected ? 'Đang cập nhật' : 'Đang kết nối'}
        </span>
      </header>

      <p className="map-page-description">
        Chia sẻ vị trí của bạn với những người đã kết nối.
      </p>

      {loadError && (
        <div className="map-message map-message-error" role="alert">
          <span>{loadError}</span>
          <button
            onClick={() => setLoadRetry((current) => current + 1)}
            type="button"
          >
            Thử lại
          </button>
        </div>
      )}
      {mapError && (
        <div className="map-message map-message-warning" role="status">
          {mapError}
          <button
            onClick={() => {
              setMapError(null)
              mapRef.current?.setStyle(mapStyleUrl)
            }}
            type="button"
          >
            Tải lại bản đồ
          </button>
        </div>
      )}
      {locationError && (
        <div className="map-message map-message-error" role="alert">
          <span>{locationError}</span>
          {trackingState === 'denied' && (
            <span className="map-message-help">
              Bạn có thể bật lại quyền Vị trí trong phần cài đặt của trình
              duyệt.
            </span>
          )}
        </div>
      )}
      {syncMessage && (
        <div className="map-message map-message-warning" role="status">
          {syncMessage}
        </div>
      )}
      {!isOnline && (
        <div className="map-message map-message-warning" role="status">
          Thiết bị đang ngoại tuyến. Vị trí bạn bè sẽ được làm mới khi có mạng.
        </div>
      )}

      <div className="map-canvas-card">
        <div
          aria-label="Bản đồ vị trí của bạn và bạn bè"
          className="map-canvas"
          ref={mapContainerRef}
        />
        {!mapReady && !mapError && (
          <div aria-live="polite" className="map-loading-overlay" role="status">
            <span className="loading-indicator" />
            <span>Đang tải bản đồ…</span>
          </div>
        )}
        <button
          aria-label="Đưa bản đồ đến vị trí của bạn"
          className="map-recenter-button"
          onClick={handleCenterOnMe}
          type="button"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="8" />
            <circle cx="12" cy="12" r="2.5" />
            <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
          </svg>
          <span>Vị trí của tôi</span>
        </button>
        <div className="map-marker-count">
          {activeFriendCount === 0
            ? 'Chưa có vị trí bạn bè'
            : `${activeFriendCount} người đang chia sẻ`}
        </div>
      </div>

      <section aria-labelledby="map-sharing-title" className="map-share-card">
        <div className="map-share-copy">
          <span aria-hidden="true" className="map-share-icon">
            ⌖
          </span>
          <div>
            <h2 id="map-sharing-title">Chia sẻ vị trí</h2>
            <p>
              {trackingState === 'requesting'
                ? 'Đang chờ quyền vị trí từ thiết bị…'
                : trackingState === 'tracking' && !isSharing
                  ? 'Đang đồng bộ vị trí an toàn…'
                  : isSharing
                    ? 'Vị trí chỉ hiển thị với người đã kết nối.'
                    : 'Bạn bè chỉ thấy vị trí khi bạn bật chia sẻ.'}
            </p>
          </div>
        </div>
        <button
          aria-checked={shareRequested || isSharing}
          aria-label="Bật hoặc tắt chia sẻ vị trí"
          className={`map-share-switch${shareRequested || isSharing ? ' is-on' : ''}`}
          disabled={initialLoading || !supabase}
          onClick={handleToggleSharing}
          role="switch"
          type="button"
        >
          <span />
        </button>
      </section>

      <section aria-labelledby="map-friends-title" className="map-friends-card">
        <div className="map-friends-heading">
          <div>
            <p className="map-section-eyebrow">Ở gần nhau hơn</p>
            <h2 id="map-friends-title">Người đã kết nối</h2>
          </div>
          <span className="map-friends-count">{contacts.length}</span>
        </div>
        {initialLoading ? (
          <div aria-live="polite" className="map-friends-loading" role="status">
            <span className="loading-indicator" />
            <span>Đang tải vị trí…</span>
          </div>
        ) : contacts.length === 0 ? (
          <p className="map-friends-empty">
            Khi bạn kết nối với ai đó, họ sẽ xuất hiện ở đây.
          </p>
        ) : (
          <ul className="map-friends-list">
            {contacts.map((contact) => {
              const location = locations.find(
                (row) =>
                  row.user_id === contact.id &&
                  row.is_sharing &&
                  sharingByUser.get(contact.id) !== false,
              )
              return (
                <li className="map-friend-row" key={contact.id}>
                  <Link
                    aria-label={`Xem hồ sơ của ${getContactLabel(contact)}`}
                    className="map-friend-avatar-link"
                    to={`/people/${contact.id}`}
                  >
                    <FriendAvatar contact={contact} />
                  </Link>
                  <span className="map-friend-copy">
                    <span className="map-friend-name">
                      {getContactLabel(contact)}
                    </span>
                    <span className="map-friend-state">
                      {location
                        ? `Đang chia sẻ · ${formatUpdatedAt(location.updated_at)}`
                        : 'Chưa bật chia sẻ vị trí'}
                    </span>
                  </span>
                  <span
                    aria-label={location ? 'Đang chia sẻ' : 'Chưa chia sẻ'}
                    className={`map-friend-presence${location ? ' is-sharing' : ''}`}
                  />
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </section>
  )
}

function getGeolocationError(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) {
    return 'Bạn đã từ chối quyền vị trí. Chia sẻ vị trí đang được tắt.'
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return 'Thiết bị chưa xác định được vị trí. Hãy thử lại ở nơi có tín hiệu tốt hơn.'
  }
  return 'Lấy vị trí mất quá nhiều thời gian. Hãy thử lại.'
}

function createMarkerElement(
  name: string,
  avatarUrl: string | null,
  isSelf: boolean,
  onActivate?: () => void,
): HTMLButtonElement {
  const marker = document.createElement('button')
  marker.type = 'button'
  marker.className = `map-avatar-marker${isSelf ? ' is-self' : ''}`
  marker.dataset.name = name
  marker.dataset.avatarUrl = avatarUrl ?? ''
  marker.title = name
  marker.setAttribute('aria-label', `Vị trí của ${name}`)
  if (onActivate) {
    marker.setAttribute('aria-label', `Xem hồ sơ của ${name}`)
    marker.addEventListener('click', onActivate)
  }

  const avatar = document.createElement('span')
  avatar.className = 'map-avatar-marker-image'
  if (avatarUrl) {
    const image = document.createElement('img')
    image.src = avatarUrl
    image.alt = ''
    avatar.append(image)
  } else {
    avatar.textContent = name.charAt(0).toLocaleUpperCase('vi-VN')
  }

  const label = document.createElement('span')
  label.className = 'map-avatar-marker-label'
  label.textContent = name
  marker.append(avatar, label)
  return marker
}

function getLocationMeasurements(coords: GeolocationCoordinates) {
  const speed = coords.speed
  const heading = coords.heading
  return {
    accuracy_m: Math.min(Math.max(coords.accuracy, 0), 1_000_000),
    heading: heading === null ? null : ((heading % 360) + 360) % 360,
    speed_mps: speed === null ? null : Math.min(Math.max(speed, 0), 10_000),
  }
}

function FriendAvatar({ contact }: { contact: ChatContact }) {
  const label = getContactLabel(contact)
  return (
    <span aria-hidden="true" className="map-friend-avatar">
      {contact.avatar_url ? (
        <img alt="" src={contact.avatar_url} />
      ) : (
        label.charAt(0).toLocaleUpperCase('vi-VN')
      )}
    </span>
  )
}

function formatUpdatedAt(timestamp: string): string {
  const date = new Date(timestamp)
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export default MapPage
