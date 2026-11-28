import type { DbClient } from "./types";
import { createAllowedSenderRepo } from "./allowedSender";
import { createAttachmentRepo } from "./attachment";
import { createAuditLogRepo } from "./auditLog";
import { createBlockedSenderRepo } from "./blockedSender";
import { createContactRepo } from "./contact";
import { createDeliveryEventRepo } from "./deliveryEvent";
import { createEmailRepo } from "./email";
import { createEmailLabelRepo } from "./emailLabel";
import { createFolderRepo } from "./folder";
import { createInboundRepo } from "./inbound";
import { createLabelRepo } from "./label";
import { createMailAddressRepo } from "./mailAddress";
import { createMailboxRepo } from "./mailbox";
import { createMailboxSettingsRepo } from "./mailboxSettings";
import { createMailFilterRepo } from "./mailFilter";
import { createOutboundRepo } from "./outbound";
import { createOutboundDeliveryRepo } from "./outboundDelivery";
import { createRecipientRepo } from "./recipient";
import { createSessionRepo } from "./session";
import { createStorageCleanupRepo } from "./storageCleanup";
import { createThreadRepo } from "./thread";
import { createUserRepo } from "./user";

export * from "./types";
export * from "./user";
export * from "./mailbox";
export * from "./mailAddress";
export * from "./folder";
export * from "./thread";
export * from "./email";
export * from "./recipient";
export * from "./attachment";
export * from "./inbound";
export * from "./outbound";
export * from "./outboundDelivery";
export * from "./deliveryEvent";
export * from "./label";
export * from "./emailLabel";
export * from "./contact";
export * from "./mailFilter";
export * from "./blockedSender";
export * from "./allowedSender";
export * from "./mailboxSettings";
export * from "./auditLog";
export * from "./storageCleanup";
export * from "./session";

export function createRepos(db: DbClient) {
  return {
    user: createUserRepo(db),
    mailbox: createMailboxRepo(db),
    mailAddress: createMailAddressRepo(db),
    folder: createFolderRepo(db),
    thread: createThreadRepo(db),
    email: createEmailRepo(db),
    recipient: createRecipientRepo(db),
    attachment: createAttachmentRepo(db),
    inbound: createInboundRepo(db),
    outbound: createOutboundRepo(db),
    outboundDelivery: createOutboundDeliveryRepo(db),
    deliveryEvent: createDeliveryEventRepo(db),
    label: createLabelRepo(db),
    emailLabel: createEmailLabelRepo(db),
    contact: createContactRepo(db),
    mailFilter: createMailFilterRepo(db),
    blockedSender: createBlockedSenderRepo(db),
    allowedSender: createAllowedSenderRepo(db),
    mailboxSettings: createMailboxSettingsRepo(db),
    auditLog: createAuditLogRepo(db),
    storageCleanup: createStorageCleanupRepo(db),
    session: createSessionRepo(db),
  };
}

export type Repos = ReturnType<typeof createRepos>;
