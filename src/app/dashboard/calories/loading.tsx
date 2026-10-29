import { Skeleton } from "@/frontend/components/dashboard/Primitives";

export default function CaloriesLoading() {
  return (
    <div className="px-gutter-mobile lg:px-gutter-desktop py-8 max-w-2xl mx-auto">
      <Skeleton className="h-7 w-32 mb-6" />
      <Skeleton className="h-52 w-full mb-6" />
      <Skeleton className="h-32 w-full mb-6" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
