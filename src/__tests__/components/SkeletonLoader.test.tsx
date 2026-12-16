import React from "react";
import { render } from "@testing-library/react-native";
import {
  SkeletonSavingsDetailPage,
  SkeletonSavingsCard,
  SkeletonSavingsPage,
  SkeletonHomePage,
} from "@/components/SkeletonLoader";

describe("SkeletonLoader components", () => {
  it("renders SkeletonSavingsDetailPage without undefined styles crash", () => {
    const { toJSON } = render(<SkeletonSavingsDetailPage />);
    expect(toJSON()).toBeTruthy();
  });

  it("renders SkeletonSavingsCard, SkeletonSavingsPage, and SkeletonHomePage cleanly", () => {
    expect(render(<SkeletonSavingsCard />).toJSON()).toBeTruthy();
    expect(render(<SkeletonSavingsPage />).toJSON()).toBeTruthy();
    expect(render(<SkeletonHomePage />).toJSON()).toBeTruthy();
  });
});
