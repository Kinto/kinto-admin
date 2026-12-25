import * as client from "@src/client";
import { BucketPermissions } from "@src/components/bucket/BucketPermissions";
import { DEFAULT_SERVERINFO } from "@src/constants";
import * as bucketHooks from "@src/hooks/bucket";
import * as sessionHooks from "@src/hooks/session";
import { canEditBucket } from "@src/permission";
import {
  mockNotifyError,
  mockNotifySuccess,
  renderWithRouter,
} from "@test/testUtils";
import { act, fireEvent, screen } from "@testing-library/react";

vi.mock("@src/permission", () => {
  return {
    __esModule: true,
    canEditBucket: vi.fn(),
  };
});

vi.mock("@src/components/PermissionsForm", () => {
  return {
    PermissionsForm: (props: {
      acls: string[];
      readonly: boolean;
      permissions: unknown;
      onSubmit: (data: { formData: unknown }) => void;
    }) => (
      <div data-testid="permissions-form">
        <span data-testid="readonly">{String(props.readonly)}</span>
        <span data-testid="acls">{props.acls.join(",")}</span>
        <button onClick={() => props.onSubmit({ formData: props.permissions })}>
          Save permissions
        </button>
      </div>
    ),
  };
});

const routeProps = {
  route: "/buckets/test-bucket/permissions",
  path: "/buckets/:bid/permissions",
};
const permissions = {
  read: ["account:user"],
  write: ["account:admin"],
};

describe("BucketPermissions component", () => {
  let setPermissions;
  let bucketMock;

  beforeEach(() => {
    setPermissions = vi.fn();
    bucketMock = vi.fn(() => ({ setPermissions }));
    canEditBucket.mockReturnValue(true);
    vi.spyOn(client, "getClient").mockReturnValue({
      bucket: bucketMock,
    } as any);
    vi.spyOn(sessionHooks, "useServerInfo").mockReturnValue({
      status: "success",
      data: DEFAULT_SERVERINFO,
    } as any);
    vi.spyOn(sessionHooks, "usePermissions").mockReturnValue([]);
    vi.spyOn(bucketHooks, "useBucket").mockReturnValue({
      id: "test-bucket",
      last_modified: 12345,
    } as any);
    vi.spyOn(bucketHooks, "useBucketPermissions").mockReturnValue(permissions);
  });

  it("renders the bucket heading and permissions tab", () => {
    renderWithRouter(<BucketPermissions />, routeProps);

    expect(screen.getByText(/Edit.*bucket permissions/).textContent).toBe(
      "Edit test-bucket bucket permissions"
    );
    expect(screen.getByRole("link", { name: "Permissions" })).toHaveClass(
      "nav-link",
      "active"
    );
  });

  it("shows a spinner until the bucket permissions are loaded", () => {
    vi.spyOn(bucketHooks, "useBucketPermissions").mockReturnValue(undefined);

    renderWithRouter(<BucketPermissions />, routeProps);

    expect(screen.getByTestId("spinner")).toBeInTheDocument();
    expect(screen.queryByTestId("permissions-form")).not.toBeInTheDocument();
  });

  it("passes the bucket permissions, ACLs and read-only state to the form", () => {
    canEditBucket.mockReturnValue(false);

    renderWithRouter(<BucketPermissions />, routeProps);

    expect(screen.getByTestId("permissions-form")).toBeInTheDocument();
    expect(screen.getByTestId("readonly")).toHaveTextContent("true");
    expect(screen.getByTestId("acls")).toHaveTextContent(
      "read,write,collection:create,group:create"
    );
    expect(canEditBucket).toHaveBeenCalledWith([], "test-bucket");
  });

  it("saves permissions with the bucket last_modified and notifies success", async () => {
    const notifySuccess = mockNotifySuccess();
    const useBucketPermissions = vi.spyOn(bucketHooks, "useBucketPermissions");

    renderWithRouter(<BucketPermissions />, routeProps);
    fireEvent.click(screen.getByText("Save permissions"));
    await act(async () => {
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(bucketMock).toHaveBeenCalledWith("test-bucket");
      expect(setPermissions).toHaveBeenCalledWith(permissions, {
        safe: true,
        last_modified: 12345,
      });
      expect(notifySuccess).toHaveBeenCalledWith("Bucket permissions updated.");
      expect(useBucketPermissions).toHaveBeenLastCalledWith("test-bucket", 1);
    });
  });

  it("notifies an error and does not refresh when saving permissions fails", async () => {
    const error = new Error("network down");
    setPermissions.mockRejectedValue(error);
    const notifyError = mockNotifyError();
    const notifySuccess = mockNotifySuccess();
    const useBucketPermissions = vi.spyOn(bucketHooks, "useBucketPermissions");

    renderWithRouter(<BucketPermissions />, routeProps);
    fireEvent.click(screen.getByText("Save permissions"));
    await act(async () => {
      await Promise.resolve();
    });

    await vi.waitFor(() => {
      expect(notifyError).toHaveBeenCalledWith(
        "Couldn't save bucket permissions",
        error
      );
      expect(notifySuccess).not.toHaveBeenCalled();
      expect(useBucketPermissions).toHaveBeenLastCalledWith("test-bucket", 0);
    });
  });
});
