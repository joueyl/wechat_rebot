# wx 4.7.1 HTTP 与 WebSocket 接口

由同版本官方 OpenAPI 自动生成。调用形式为 `client.api.分组.方法(options)`。

## accounts

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `cancelAccountOperation` | `DELETE /v1/accounts/{a}/account-operations/{id}` | 令牌（权限随操作） | json |
| `cancelOperation` | `DELETE /v1/accounts/{a}/operations/{id}` | 令牌（权限随操作） | json |
| `createAccount` | `POST /v1/accounts` | admin | json |
| `getAccount` | `GET /v1/accounts/{a}` | read | json |
| `getAccountOperation` | `GET /v1/accounts/{a}/account-operations/{id}` | 令牌（权限随操作） | json |
| `getAccountSchema` | `GET /v1/accounts/{a}/schema` | read | json |
| `getAccountSettings` | `GET /v1/accounts/{a}/settings` | read | json |
| `getAccountStorage` | `GET /v1/accounts/{a}/storage` | read | json |
| `getCapabilities` | `GET /v1/accounts/{a}/capabilities` | read | json |
| `getOperation` | `GET /v1/accounts/{a}/operations/{id}` | 令牌（权限随操作） | json |
| `listAccounts` | `GET /v1/accounts` | read | json |
| `prepareOfficialProfile` | `POST /v1/profiles/official` | admin | json |
| `recoverProjection` | `POST /v1/accounts/{a}/projection/recover` | admin | json |
| `removeAccount` | `DELETE /v1/accounts/{a}` | admin | json |
| `sync` | `POST /v1/accounts/{a}/sync` | login | json |
| `updateAccount` | `PATCH /v1/accounts/{a}` | admin | json |
| `updateAccountSettings` | `PATCH /v1/accounts/{a}/settings` | media | json |

## auth

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `connect` | `POST /v1/accounts/{a}/connect` | login | json |
| `disconnect` | `POST /v1/accounts/{a}/disconnect` | login | json |
| `disconnectAuth` | `POST /v1/accounts/{a}/auth/disconnect` | login | json |
| `forgetCredentials` | `POST /v1/accounts/{a}/forget-credentials` | login | json |
| `getAccountOperationQr` | `GET /v1/accounts/{a}/account-operations/{id}/qr` | login | raw |
| `getOperationQr` | `GET /v1/accounts/{a}/operations/{id}/qr` | login | raw |
| `login` | `POST /v1/accounts/{a}/auth/login` | login | json |
| `logout` | `POST /v1/accounts/{a}/logout` | login | json |
| `logoutLocal` | `POST /v1/accounts/{a}/auth/logout-local` | login | json |

## calls

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `createCallSocketTicket` | `POST /v1/accounts/{a}/calls/tickets` | calls | json |
| `getCurrentCall` | `GET /v1/accounts/{a}/calls/current` | calls | json |
| `openCallControlSocket` | `GET /v1/accounts/{a}/calls/socket` | calls | websocket |
| `openCallMediaSocket` | `GET /v1/accounts/{a}/calls/{call}/media` | calls | websocket |

## contacts

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `acceptContactRequest` | `POST /v1/accounts/{a}/contact-requests/{id}/accept` | admin | json |
| `contactLabels` | `GET /v1/accounts/{a}/contact-labels` | read | json |
| `contactMutationByKey` | `GET /v1/accounts/{a}/contact-mutations/by-idempotency-key` | admin | json |
| `contactRequest` | `GET /v1/accounts/{a}/contact-requests/{id}` | read | json |
| `contactRequests` | `GET /v1/accounts/{a}/contact-requests` | read | json |
| `createContactLabel` | `POST /v1/accounts/{a}/contact-labels` | admin | json |
| `deleteContactLabel` | `DELETE /v1/accounts/{a}/contact-labels/{id}` | admin | json |
| `deleteContactRequest` | `DELETE /v1/accounts/{a}/contact-requests/{id}` | admin | json |
| `getAvatar` | `GET /v1/accounts/{a}/avatars/{id}` | media | raw |
| `getContact` | `GET /v1/accounts/{a}/contacts/{id}` | read | json |
| `listContacts` | `GET /v1/accounts/{a}/contacts` | read | json |
| `lookupContacts` | `POST /v1/accounts/{a}/contacts/lookup` | read | json |
| `refreshAvatar` | `POST /v1/accounts/{a}/avatars/{id}/refresh` | media, read | json |
| `refreshContact` | `POST /v1/accounts/{a}/contacts/{id}/refresh` | read | json |
| `refreshContactLabels` | `POST /v1/accounts/{a}/contact-labels/refresh` | read | json |
| `removeContact` | `DELETE /v1/accounts/{a}/contacts/{id}` | admin | json |
| `renameContactLabel` | `PATCH /v1/accounts/{a}/contact-labels/{id}` | admin | json |
| `searchContacts` | `POST /v1/accounts/{a}/search/contacts` | read | json |
| `sendContactRequest` | `POST /v1/accounts/{a}/contact-requests` | admin | json |
| `syncContacts` | `POST /v1/accounts/{a}/contact-sync` | read | json |
| `updateContact` | `PATCH /v1/accounts/{a}/contacts/{id}` | admin | json |

## events

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `acknowledgeEvents` | `POST /v1/accounts/{a}/consumers/{consumer}/ack` | read | json |
| `listEvents` | `GET /v1/accounts/{a}/events` | read | json-or-sse |
| `streamEvents` | `GET /v1/accounts/{a}/events/stream` | read | sse |

## favorites

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `addFavorite` | `POST /v1/accounts/{a}/favorites` | admin | json |
| `deleteFavorite` | `DELETE /v1/accounts/{a}/favorites/{id}` | admin | json |
| `deleteFavoriteTag` | `DELETE /v1/accounts/{a}/favorite-tags/{id}` | admin | json |
| `favorite` | `GET /v1/accounts/{a}/favorites/{id}` | read | json |
| `favorites` | `GET /v1/accounts/{a}/favorites` | read | json |
| `favoriteTags` | `GET /v1/accounts/{a}/favorite-tags` | read | json |
| `getFavoriteArticle` | `GET /v1/accounts/{a}/favorites/{id}/article` | read | json |
| `getFavoriteChannelsMedia` | `GET /v1/accounts/{a}/favorites/{id}/channels/content` | media | raw |
| `listFavoriteItemMedia` | `GET /v1/accounts/{a}/favorites/{id}/items/{dataId}/media` | media | json |
| `renameFavoriteTag` | `PATCH /v1/accounts/{a}/favorite-tags/{id}` | admin | json |
| `setFavoriteNote` | `PUT /v1/accounts/{a}/favorites/{id}/note` | admin | json |
| `startFavoriteItemMediaTransfer` | `POST /v1/accounts/{a}/favorites/{id}/items/{dataId}/media-transfers` | media | json |
| `updateFavoriteTags` | `PATCH /v1/accounts/{a}/favorites/{id}` | admin | json |

## groups

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `addGroupMembers` | `POST /v1/accounts/{a}/groups/{room}/members` | admin | json |
| `clearGroupAnnouncement` | `DELETE /v1/accounts/{a}/groups/{id}/announcement` | admin | json |
| `createGroup` | `POST /v1/accounts/{a}/groups` | admin | json |
| `getGroup` | `GET /v1/accounts/{a}/groups/{id}` | read | json |
| `getGroupMember` | `GET /v1/accounts/{a}/groups/{id}/members/{username}` | read | json |
| `getGroupQrCode` | `GET /v1/accounts/{a}/groups/{id}/qr-code` | admin | raw |
| `leaveGroup` | `POST /v1/accounts/{a}/groups/{id}/leave` | admin | json |
| `listGroupMembers` | `GET /v1/accounts/{a}/groups/{room}/members` | read | json |
| `listGroups` | `GET /v1/accounts/{a}/groups` | read | json |
| `lookupGroup` | `GET /v1/accounts/{a}/groups/{room}/lookup` | read | json |
| `refreshGroup` | `POST /v1/accounts/{a}/groups/{id}/refresh` | read | json |
| `refreshGroupMembers` | `POST /v1/accounts/{a}/groups/{id}/members/refresh` | read | json |
| `removeGroupMembers` | `DELETE /v1/accounts/{a}/groups/{room}/members` | admin | json |
| `setGroupAnnouncement` | `PUT /v1/accounts/{a}/groups/{id}/announcement` | admin | json |
| `setMyGroupName` | `PUT /v1/accounts/{a}/groups/{id}/my-name` | admin | json |
| `syncGroups` | `POST /v1/accounts/{a}/group-sync` | read | json |
| `updateGroup` | `PATCH /v1/accounts/{a}/groups/{id}` | admin | json |

## media

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `cancelJob` | `POST /v1/accounts/{a}/jobs/{id}/cancel` | 令牌（权限随操作） | json |
| `cancelMediaJob` | `POST /v1/accounts/{a}/media-jobs/{id}/cancel` | 令牌（权限随操作） | json |
| `createMediaTicket` | `POST /v1/accounts/{a}/media-tickets` | media | json |
| `getJob` | `GET /v1/accounts/{a}/jobs/{id}` | 令牌（权限随操作） | json |
| `getMediaAsset` | `GET /v1/accounts/{a}/media/{id}` | media | json |
| `getMediaContent` | `GET /v1/accounts/{a}/media/{id}/content` | media | raw |
| `getMediaJob` | `GET /v1/accounts/{a}/media-jobs/{id}` | 令牌（权限随操作） | json |
| `getMessageCardAvatar` | `GET /v1/accounts/{a}/messages/{id}/card-avatar` | media | raw |
| `getMessageImage` | `GET /v1/accounts/{a}/messages/{id}/image` | media | raw |
| `listChatHistoryItemMedia` | `GET /v1/accounts/{a}/messages/{id}/items/{item}/media` | media | json |
| `listMessageMedia` | `GET /v1/accounts/{a}/messages/{id}/media` | media | json |
| `lookupMedia` | `POST /v1/accounts/{a}/media/lookup` | media | json |
| `releaseUpload` | `DELETE /v1/accounts/{a}/uploads/{id}` | send | json |
| `repairMediaWriteback` | `POST /v1/accounts/{a}/media-writeback/repair` | media | json |
| `retryJob` | `POST /v1/accounts/{a}/jobs/{id}/retry` | 令牌（权限随操作） | json |
| `retryJobCompletedUpload` | `POST /v1/accounts/{a}/jobs/{id}/retry-completed-upload` | send | json |
| `retryMediaJob` | `POST /v1/accounts/{a}/media-jobs/{id}/retry` | 令牌（权限随操作） | json |
| `retryMediaJobCompletedUpload` | `POST /v1/accounts/{a}/media-jobs/{id}/retry-completed-upload` | send | json |
| `startChatHistoryItemMediaTransfer` | `POST /v1/accounts/{a}/messages/{id}/items/{item}/media-transfers` | media | json |
| `startMediaTransfer` | `POST /v1/accounts/{a}/messages/{id}/media-transfers` | media | json |
| `uploadSource` | `POST /v1/accounts/{a}/uploads` | send | json |

## messages

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `acceptTransfer` | `POST /v1/accounts/{a}/messages/{id}/transfer/accept` | admin | json |
| `cancelMessageDownload` | `DELETE /v1/accounts/{a}/downloads/{id}` | read | json |
| `cancelSend` | `POST /v1/accounts/{a}/sends/{id}/cancel` | send | json |
| `createMessageDownload` | `POST /v1/accounts/{a}/downloads` | read | json |
| `createSend` | `POST /v1/accounts/{a}/sends` | send | json |
| `forwardByKey` | `GET /v1/accounts/{a}/forwards/by-idempotency-key` | read, send | json |
| `forwardMessages` | `POST /v1/accounts/{a}/forwards` | read, send | json |
| `getMessage` | `GET /v1/accounts/{a}/messages/{id}` | read | json |
| `getMessageArticle` | `GET /v1/accounts/{a}/messages/{id}/article` | read | json |
| `getMessageDownload` | `GET /v1/accounts/{a}/downloads/{id}` | read | json |
| `getMessageDownloadContent` | `GET /v1/accounts/{a}/downloads/{id}/content` | read | raw |
| `getRedPacket` | `GET /v1/accounts/{a}/messages/{id}/red-packet` | read | json |
| `getSend` | `GET /v1/accounts/{a}/sends/{id}` | send | json |
| `getSendByKey` | `GET /v1/accounts/{a}/sends/by-idempotency-key` | send | json |
| `listThreadMessages` | `GET /v1/accounts/{a}/threads/{thread}/messages` | read | json |
| `openRedPacket` | `POST /v1/accounts/{a}/messages/{id}/red-packet/open` | admin | json |
| `pendingTransfers` | `GET /v1/accounts/{a}/transfers` | read | json |
| `previewMessageDownload` | `POST /v1/accounts/{a}/downloads/preview` | read | json |
| `recallMessage` | `POST /v1/accounts/{a}/messages/{id}/recall` | send | json |
| `refuseTransfer` | `POST /v1/accounts/{a}/messages/{id}/transfer/refuse` | admin | json |
| `searchMessages` | `GET /v1/accounts/{a}/messages` | read | json |

## moments

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `commentMoment` | `POST /v1/accounts/{a}/moments/{id}/comments` | send | json |
| `deleteMoment` | `DELETE /v1/accounts/{a}/moments/{id}` | send | json |
| `deleteMomentComment` | `DELETE /v1/accounts/{a}/moments/{id}/comments/{comment}` | send | json |
| `getMoment` | `GET /v1/accounts/{a}/moments/{id}` | read | json |
| `getMomentArticle` | `GET /v1/accounts/{a}/moments/{id}/article` | read | json |
| `getMomentMedia` | `GET /v1/accounts/{a}/moments/{id}/media/{index}/content` | media | raw |
| `likeMoment` | `PUT /v1/accounts/{a}/moments/{id}/like` | send | json |
| `listMomentNotices` | `GET /v1/accounts/{a}/moment-notices` | read | json |
| `listMoments` | `GET /v1/accounts/{a}/moments` | read | json |
| `markMomentNoticesRead` | `POST /v1/accounts/{a}/moment-notices/read` | read-state | json |
| `postMoment` | `POST /v1/accounts/{a}/moments` | send | json |
| `unlikeMoment` | `DELETE /v1/accounts/{a}/moments/{id}/like` | send | json |

## stickers

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `addCustomSticker` | `POST /v1/accounts/{a}/custom-stickers` | send | json |
| `addStickerPack` | `PUT /v1/accounts/{a}/sticker-packs/{id}/membership` | send | json |
| `createStickerPreparation` | `POST /v1/accounts/{a}/sticker-preparations` | send | json |
| `downloadSticker` | `POST /v1/accounts/{a}/sticker-downloads` | media | json |
| `getCustomSticker` | `GET /v1/accounts/{a}/custom-stickers/{id}` | media | json |
| `getStickerPreparation` | `GET /v1/accounts/{a}/sticker-preparations/{id}` | media | json |
| `listCustomStickers` | `GET /v1/accounts/{a}/custom-stickers` | media | json |
| `moveCustomSticker` | `PATCH /v1/accounts/{a}/custom-stickers/{id}` | send | json |
| `removeCustomSticker` | `DELETE /v1/accounts/{a}/custom-stickers/{id}` | send | json |
| `removeStickerPack` | `DELETE /v1/accounts/{a}/sticker-packs/{id}/membership` | send | json |
| `stickerCollections` | `GET /v1/accounts/{a}/sticker-collections` | media | json |
| `stickerPack` | `GET /v1/accounts/{a}/sticker-packs/{id}` | media | json |
| `stickerPackItem` | `GET /v1/accounts/{a}/sticker-packs/{id}/stickers/{stickerId}` | media | json |
| `stickerPackItems` | `GET /v1/accounts/{a}/sticker-packs/{id}/stickers` | media | json |
| `stickerPacks` | `GET /v1/accounts/{a}/sticker-packs` | media | json |
| `syncStickers` | `POST /v1/accounts/{a}/sticker-syncs` | send | json |

## system

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `getStatus` | `GET /v1/status` | read | json |
| `health` | `GET /health` | 无 | json |
| `shutdownDaemon` | `POST /v1/daemon/shutdown` | owner | json |

## threads

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `getThread` | `GET /v1/accounts/{a}/threads/{id}` | read | json |
| `listThreads` | `GET /v1/accounts/{a}/threads` | read | json |
| `markThreadRead` | `POST /v1/accounts/{a}/threads/{thread}/read-state` | read-state | json |
| `setThreadFold` | `PUT /v1/accounts/{a}/threads/{id}/fold` | admin | json |
| `setThreadNotifications` | `PUT /v1/accounts/{a}/threads/{id}/notifications` | admin | json |
| `setThreadPin` | `PUT /v1/accounts/{a}/threads/{id}/pin` | admin | json |

## tokens

| 方法 | HTTP 路由 | 文档权限 | 返回方式 |
| --- | --- | --- | --- |
| `issueToken` | `POST /v1/tokens` | owner | json |
| `listTokens` | `GET /v1/tokens` | owner | json |
| `revokeToken` | `DELETE /v1/tokens/{id}` | owner | json |
