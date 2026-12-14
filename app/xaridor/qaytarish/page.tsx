import {ReturnsPage} from "@/components/shared/returns-page";
export const dynamic="force-dynamic";
export default function Page({searchParams}:{searchParams:{order?:string}}) {
  return <ReturnsPage role="customer" order={searchParams.order}/>;
}
