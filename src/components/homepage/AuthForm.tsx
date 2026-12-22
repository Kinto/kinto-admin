import BaseForm from "../BaseForm";
import ServerHistory from "./ServerHistory";
import type { IChangeEvent } from "@rjsf/core";
import type { RJSFSchema } from "@rjsf/utils";
import { resetClient, setupClient } from "@src/client";
import {
  ANONYMOUS_AUTH,
  DEFAULT_SERVERINFO,
  SINGLE_SERVER,
} from "@src/constants";
import {
  clearNotifications,
  notifyError,
  notifySuccess,
} from "@src/hooks/notifications";
import { useServerHistory } from "@src/hooks/servers";
import { setAuth } from "@src/hooks/session";
import type { ServerInfo, ServerInfoState } from "@src/types";
import { getAuthLabel, getServerByPriority, omit } from "@src/utils";
import { useEffect, useState } from "react";

const KNOWN_AUTH_METHODS = [
  "basicauth",
  "accounts",
  "ldap",
  // "openid", // Special case as we need one auth method per openid provider.
];

const baseAuthSchema = {
  type: "object",
  title: "Setup",
  required: ["server", "authType"],
  properties: {
    server: {
      type: "string",
      title: "Server",
      format: "uri",
    },
    authType: {
      type: "string",
      title: "Authentication method",
      oneOf: [
        {
          type: "string",
          const: ANONYMOUS_AUTH,
          title: getAuthLabel(ANONYMOUS_AUTH),
        },
      ],
    },
  },
};

const baseUISchema = {
  server: {
    "ui:placeholder": "https://server.com/v1",
    "ui:pattern": "^https?://.+/v\\d+/?",
  },
  authType: {
    "ui:widget": "radio",
  },
};

const loginPasswordSchema = function (title) {
  return {
    credentials: {
      type: "object",
      title: title,
      required: ["username", "password"],
      properties: {
        username: {
          type: "string",
          title: "Username",
        },
        password: {
          type: "string",
          title: "Password",
        },
      },
    },
  };
};

const loginPasswordUiSchema = {
  credentials: {
    password: { "ui:widget": "password" },
  },
};

const authSchemas = authType => {
  const customizedSchemas: object = {
    accounts: {
      schema: {
        ...baseAuthSchema,
        required: [...baseAuthSchema.required, "credentials"],
        properties: {
          ...baseAuthSchema.properties,
          ...loginPasswordSchema("Account credentials"),
        },
      },
      uiSchema: {
        ...baseUISchema,
        ...loginPasswordUiSchema,
      },
    },
    basicauth: {
      schema: {
        ...baseAuthSchema,
        required: [...baseAuthSchema.required, "credentials"],
        properties: {
          ...baseAuthSchema.properties,
          ...loginPasswordSchema("BasicAuth credentials"),
        },
      },
      uiSchema: {
        ...baseUISchema,
        ...loginPasswordUiSchema,
      },
    },
    ldap: {
      schema: {
        ...baseAuthSchema,
        required: [...baseAuthSchema.required, "credentials"],
        properties: {
          ...baseAuthSchema.properties,
          credentials: {
            type: "object",
            title: "LDAP credentials",
            required: ["username", "password"],
            properties: {
              username: {
                type: "string",
                title: "Email",
              },
              password: {
                type: "string",
                title: "Password",
              },
            },
          },
        },
      },
      uiSchema: {
        ...baseUISchema,
        credentials: {
          password: { "ui:widget": "password" },
        },
      },
    },
  };
  if (authType in customizedSchemas) {
    return customizedSchemas[authType];
  }

  // Return the standard schemas if no customization is needed (eg for
  // anonymous, openid).
  return {
    schema: {
      ...baseAuthSchema,
    },
    uiSchema: {
      ...baseUISchema,
    },
  };
};

/**
 * Use the servers history for the default server field value when available.
 */
function extendSchemaWithHistory(schema, servers, authMethods): RJSFSchema {
  const serverURL = getServerByPriority(servers);
  return {
    ...schema,
    properties: {
      ...schema.properties,
      authType: {
        ...schema.properties.authType,
        oneOf: authMethods.map(x => {
          return { type: "string", const: x, title: getAuthLabel(x) };
        }),
      },
      server: {
        ...schema.properties.server,
        default: serverURL,
      },
    },
  };
}

/**
 * Render the server field with the server history widget, and hide the auth
 * method choice when the server only supports one.
 */
function extendUiSchemaWithHistory(
  uiSchema,
  getServerInfo,
  serverChange,
  singleAuthMethod
) {
  const authType = {
    authType: {
      ...uiSchema.authType,
      "ui:widget": singleAuthMethod ? "hidden" : "radio",
    },
  };

  if (SINGLE_SERVER) {
    return {
      ...uiSchema,
      ...authType,
      server: {
        "ui:widget": "hidden",
      },
      "ui:options": {
        getServerInfo,
      },
    };
  }
  return {
    ...uiSchema,
    ...authType,
    server: {
      ...uiSchema.server,
      "ui:widget": ServerHistory,
      "ui:options": {
        getServerInfo,
        serverChange,
      },
    },
  };
}

function getSupportedAuthMethods(serverInfo: ServerInfo): string[] {
  if (!serverInfo) return [];
  const { capabilities } = serverInfo;
  const { openid: { providers } = { providers: [] } } = capabilities;
  // Check which of our known auth implementations are supported by the server.
  const supportedAuthMethods = KNOWN_AUTH_METHODS.filter(
    a => a in capabilities
  );
  // Add an auth method for each single openid provider supported by the server.
  const openIdMethods = providers.map(provider => `openid-${provider.name}`);
  return [ANONYMOUS_AUTH].concat(supportedAuthMethods).concat(openIdMethods);
}

function navigateToOpenID(authFormData: any, provider: any) {
  const { origin, pathname } = document.location;
  const { server } = authFormData;
  const strippedServer = server.replace(/\/$/, "");
  const { auth_path: authPath } = provider;
  const strippedAuthPath = authPath.replace(/^\//, "");
  const payload = btoa(JSON.stringify(authFormData));
  const redirect = encodeURIComponent(`${origin}${pathname}#/auth/${payload}/`);
  window.location.href = `${strippedServer}/${strippedAuthPath}?callback=${redirect}&scope=openid email`;
  notifySuccess("Redirecting to auth provider...");
}

export default function AuthForm() {
  const { serverHistory, addServerToHistory } = useServerHistory();
  const [serverInfoState, setServerInfoState] = useState<ServerInfoState>({
    status: "idle",
  });
  const serverInfo = serverInfoState.data ?? DEFAULT_SERVERINFO;
  const authType =
    (serverHistory.length && serverHistory[0].authType) || ANONYMOUS_AUTH;
  const { schema: currentSchema, uiSchema: curentUiSchema } =
    authSchemas(authType);

  const [schema, setSchema] = useState(currentSchema);
  const [uiSchema, setUiSchema] = useState(curentUiSchema);
  const [formData, setFormData] = useState({
    authType,
    server: getServerByPriority(serverHistory),
  });

  const serverChangeCallback = async () => {
    setServerInfoState({ status: "loading" });
  };

  const serverInfoCallback = async (auth, { clearErrors = true } = {}) => {
    try {
      setServerInfoState({ status: "loading" });

      const newInfo = await setupClient(auth).fetchServerInfo();
      setServerInfoState({ status: "success", data: newInfo });
      setFormData({
        server: auth.server,
        authType:
          serverHistory.find(x => x.server === auth.server)?.authType ??
          ANONYMOUS_AUTH,
      });

      const { schema, uiSchema } = authSchemas(authType);
      setSchema(schema);
      setUiSchema(uiSchema);

      const { project_name: rawProjectName } = newInfo;
      const projectName = rawProjectName == "kinto" ? "Kinto" : rawProjectName;
      document.title = projectName + " Administration";

      if (clearErrors) {
        clearNotifications();
      }
    } catch (ex) {
      setServerInfoState({ status: "error", error: ex });
      notifyError("Unable to retrieve server information", ex);
    }
    resetClient();
  };

  useEffect(() => {
    // load last used server by default
    if (SINGLE_SERVER || serverHistory?.length > 0) {
      // Keep existing notifications on initial load
      // (eg. a login error before redirecting here)
      serverInfoCallback(
        {
          authType: ANONYMOUS_AUTH,
          server: SINGLE_SERVER ?? serverHistory[0].server,
        },
        { clearErrors: false }
      );
    }
  }, []);

  const authMethods = getSupportedAuthMethods(serverInfo);
  const singleAuthMethod = authMethods.length === 1;
  const finalSchema = extendSchemaWithHistory(
    schema,
    serverHistory,
    authMethods
  );
  const finalUiSchema = extendUiSchemaWithHistory(
    uiSchema,
    serverInfoCallback,
    serverChangeCallback,
    singleAuthMethod
  );

  const onChange = (evt: IChangeEvent<any>) => {
    const { formData } = evt;
    const { authType } = formData;
    const { schema, uiSchema } = authSchemas(authType);
    const omitCredentials =
      [ANONYMOUS_AUTH].includes(authType) || authType.startsWith("openid-");
    const specificFormData = omitCredentials
      ? omit(formData, ["credentials"])
      : { credentials: {}, ...formData, authType };

    setSchema(schema);
    setUiSchema(uiSchema);
    setFormData(specificFormData);
  };

  const onSubmit = async ({ formData }: RJSFSchema) => {
    let { authType } = formData;
    let openidProvider = null;
    if (authType.startsWith("openid-")) {
      openidProvider = authType.replace("openid-", "");
      authType = "openid";
    }

    const extendedFormData = {
      ...formData,
      redirectURL: `${location.pathname || "/"}${location.hash || ""}`,
    };
    switch (authType) {
      case "openid": {
        const {
          capabilities: { openid: { providers } = { providers: [] } },
        } = serverInfo as ServerInfo; // As this point, server info is populated.
        const providerData = providers.find(p => p.name === openidProvider);
        if (!providerData) {
          throw new Error("Couldn't find provider data in the state. Bad.");
        }
        addServerToHistory(formData.server, formData.authType);
        return navigateToOpenID(extendedFormData, providerData);
      }
      case "anonymous": {
        addServerToHistory(formData.server, formData.authType);
        setAuth(extendedFormData);
        break;
      }
      default: {
        try {
          const serverInfoWithAuth =
            await setupClient(extendedFormData).fetchServerInfo();
          if (!serverInfoWithAuth.user) {
            notifyError("Authentication failed.", {
              message: `Could not authenticate with ${getAuthLabel(authType)}`,
            });
            return;
          }
          addServerToHistory(formData.server, formData.authType);
          setAuth(extendedFormData);
        } catch (ex) {
          notifyError("Couldn't complete login.", ex);
        }
      }
    }
  };

  return (
    <div className="card">
      <div className="card-body">
        <BaseForm
          schema={finalSchema}
          uiSchema={finalUiSchema}
          formData={formData}
          onChange={onChange}
          onSubmit={onSubmit}
          showSpinner={serverInfoState.status === "loading"}
        >
          <button
            type="submit"
            className="btn btn-primary"
            disabled={serverInfoState.status === "error"}
          >
            {"Sign in using "}
            {getAuthLabel(formData.authType)}
          </button>
        </BaseForm>
      </div>
    </div>
  );
}
