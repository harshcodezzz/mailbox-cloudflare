import { Hono } from "hono";
import adminAlias from "./admin/alias";
import adminAnalytics from "./admin/analytics";
import adminMailbox from "./admin/mailbox";
import adminUser from "./admin/user";
import auth from "./auth";
import health from "./health";
import logout from "./logout";
import recover from "./recover";
import userAttachment from "./user/attachment";
import userContact from "./user/contact";
import userFilter from "./user/filter";
import userFolder from "./user/folder";
import userLabel from "./user/label";
import userMail from "./user/mail";
import userSession from "./user/session";
import userSettings from "./user/settings";

const routes = new Hono<{ Bindings: Env }>();

routes.route("/health", health);
routes.route("/auth", auth);
routes.route("/logout", logout);
routes.route("/recover", recover);
routes.route("/admin/user", adminUser);
routes.route("/admin/mailbox", adminMailbox);
routes.route("/admin/alias", adminAlias);
routes.route("/admin/analytics", adminAnalytics);
routes.route("/user/session", userSession);
routes.route("/user/folder", userFolder);
routes.route("/user/mail", userMail);
routes.route("/user/attachment", userAttachment);
routes.route("/user/label", userLabel);
routes.route("/user/contact", userContact);
routes.route("/user/filter", userFilter);
routes.route("/user/settings", userSettings);

export {
  adminAlias,
  adminAnalytics,
  adminMailbox,
  adminUser,
  auth,
  health,
  logout,
  recover,
  userAttachment,
  userContact,
  userFilter,
  userFolder,
  userMail,
  userSession,
  userSettings,
};
export default routes;
