import BucketGroups from "@src/components/bucket/BucketGroups";
import { DEFAULT_SERVERINFO } from "@src/constants";
import * as groupHooks from "@src/hooks/group";
import * as sessionHooks from "@src/hooks/session";
import { canCreateGroup } from "@src/permission";
import { renderWithRouter } from "@test/testUtils";
import { screen } from "@testing-library/react";

vi.mock("@src/permission", () => {
  return {
    __esModule: true,
    canCreateGroup: vi.fn(),
  };
});

const routeProps = {
  route: "/buckets/test-bucket/groups",
  path: "/buckets/:bid/groups",
};

describe("BucketGroups component", () => {
  beforeEach(() => {
    vi.spyOn(sessionHooks, "useServerInfo").mockReturnValue({
      status: "success",
      data: DEFAULT_SERVERINFO,
    } as any);
    vi.spyOn(sessionHooks, "usePermissions").mockReturnValue([]);
    canCreateGroup.mockReturnValue(true);
  });

  it("renders the bucket heading and the active groups tab", () => {
    vi.spyOn(groupHooks, "useGroupList").mockReturnValue(undefined);

    renderWithRouter(<BucketGroups />, routeProps);

    expect(screen.getByText(/Groups of/).textContent).toBe(
      "Groups of test-bucket"
    );
    const activeTab = screen.getByRole("link", { name: "Groups" });
    expect(activeTab).toHaveClass("nav-link", "active");
    expect(activeTab).toHaveAttribute("href", "/buckets/test-bucket/groups");
  });

  it("shows a spinner and hides the create action while groups are loading", () => {
    vi.spyOn(groupHooks, "useGroupList").mockReturnValue(undefined);

    renderWithRouter(<BucketGroups />, routeProps);

    expect(screen.getByTestId("spinner")).toBeInTheDocument();
    expect(screen.queryByText("Create group")).not.toBeInTheDocument();
  });

  it("explains when the bucket has no groups", () => {
    vi.spyOn(groupHooks, "useGroupList").mockReturnValue({
      data: [],
      hasNextPage: false,
    } as any);

    renderWithRouter(<BucketGroups />, routeProps);

    expect(screen.getByText("This bucket has no groups.")).toBeInTheDocument();
    expect(screen.getByText("Create group")).toBeInTheDocument();
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
  });

  it("lists groups with their members and edit link", () => {
    vi.spyOn(groupHooks, "useGroupList").mockReturnValue({
      data: [
        {
          id: "group-a",
          members: ["alice", "bob"],
          last_modified: 1699997106916,
        },
      ],
      hasNextPage: false,
    } as any);

    renderWithRouter(<BucketGroups />, routeProps);

    expect(screen.getByRole("link", { name: "group-a" })).toHaveAttribute(
      "href",
      "/buckets/test-bucket/groups/group-a/attributes"
    );
    expect(screen.getByText("alice, bob")).toBeInTheDocument();
    expect(screen.getByTitle("Edit groups attributes")).toBeInTheDocument();
  });
});
