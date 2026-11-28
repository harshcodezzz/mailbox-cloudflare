import { Hono } from "hono";
import { handleInboundEmail } from "./inbound";
import { errorHandler } from "./middleware/error";
import { notFoundHandler } from "./middleware/notfound";
import routes from "./routes";

const app = new Hono<{ Bindings: Env }>();

app.onError(errorHandler);
app.notFound(notFoundHandler);
app.route("/api/v1", routes);

export default {
  fetch: app.fetch,
  email: handleInboundEmail,
};
