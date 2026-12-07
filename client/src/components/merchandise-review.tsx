import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const workspaces: Record<string, { title: string; queue: string; description: string; empty: string }> = {
  staging_admin: {title:"Merchandise Administration", queue:"Order overview", description:"Monitor orders across checkout, payment review, fulfillment, and delivery.", empty:"No test orders yet."},
  auditor: {title:"Merchandise Audit", queue:"Order history", description:"Review the status and submitted references for staging orders.", empty:"No test orders yet."},
  employee: {title:"Merchandise Buyer", queue:"My orders", description:"Place a test order and submit a simulated receipt.", empty:"You haven’t placed a test order yet."},
  finance_reviewer: {title:"Merchandise Finance", queue:"Receipts awaiting verification", description:"Match each submitted receipt reference and amount to its order before warehouse fulfillment.", empty:"No receipts are awaiting verification."},
  merchandise_warehouse: {title:"Merchandise Warehouse", queue:"Orders ready to pack", description:"Pack orders after Finance verifies the receipt.", empty:"No orders are ready to pack."},
  merchandise_delivery: {title:"Merchandise Delivery", queue:"Dispatch and delivery queue", description:"Dispatch packed orders and record completed deliveries.", empty:"No orders are awaiting dispatch or delivery."},
};
const endpoint = "/api/merchandise/review/orders";
const actions: Record<string, Record<string, [string, string]>> = {
  employee: { awaiting_receipt: ["receipt", "Submit test receipt"] },
  finance_reviewer: { awaiting_finance: ["verify", "Verify test receipt"] },
  merchandise_warehouse: { payment_verified: ["pack", "Mark packed"] },
  merchandise_delivery: { packed: ["dispatch", "Dispatch test order"], out_for_delivery: ["deliver", "Mark delivered"] },
};
export type CatalogProduct = {id: number; sku: string; name: string; price: string; stockQuantity: number};
type Order = {id:string; product_name:string; quantity:number; subtotal:string; delivery_fee:string; total:string; status:string; receipt_reference:string|null};
type Review = {role:string; username:string; orders:Order[]};

async function request<T>(url:string, body?:object):Promise<T> {
  const response = await fetch(url, body && {
    method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Merchandise review is unavailable.");
  return result;
}

export default function MerchandiseReview({products}: {products:CatalogProduct[]}) {
  const review = useQuery({queryKey:[endpoint], queryFn:()=>request<Review>(endpoint), retry:false});
  const [showHistory,setShowHistory] = useState(false);
  const [message,setMessage] = useState("");
  const checkoutAttempt = useRef<{id:string; productId:number; quantity:number}>();
  const mutation = useMutation({
    mutationFn: ({url,body}:{url:string;body:object}) => request(url,body),
    onMutate: () => setMessage(""),
    onSuccess: (_data, variables) => {
      if (variables.url === endpoint) checkoutAttempt.current = undefined;
      setMessage(variables.url === endpoint ? "Test order created." : "Test order updated.");
      void review.refetch();
    },
    onError: (error) => setMessage(error.message),
  });

  function createOrder(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const productId = Number(data.get("productId"));
    const quantity = Number(data.get("quantity"));
    if (checkoutAttempt.current?.productId !== productId || checkoutAttempt.current.quantity !== quantity) {
      checkoutAttempt.current = {id:crypto.randomUUID(), productId, quantity};
    }
    mutation.mutate({url:endpoint, body:checkoutAttempt.current});
  }

  function advance(event:FormEvent<HTMLFormElement>, orderId:string, action:string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    mutation.mutate({url:`${endpoint}/${orderId}/${action}`, body:Object.fromEntries(form)});
  }

  const role = review.data?.role;
  const workspace = role ? workspaces[role] : undefined;
  const queueActions = role ? actions[role] : undefined;
  const hasQueue = Boolean(queueActions && role !== "employee");
  const allOrders = review.data?.orders ?? [];
  const orders = allOrders.filter(order => !hasQueue ||
    Boolean(queueActions?.[order.status]) !== showHistory);

  return <main className="mx-auto max-w-6xl px-4 py-12">
    <nav aria-label="Merchandise workspace navigation" className="mb-8 flex flex-wrap items-center gap-3">
      <Button variant="outline" asChild><a href="/">Back to website</a></Button>
      <Button variant="outline" asChild><a href="/general-merchandise">Storefront</a></Button>
      <Button variant="outline" asChild><a href="/general-merchandise?review=quotes">Quoted orders and projects</a></Button>
      <Button variant="outline" asChild><a href="/staging">Review workspace</a></Button>
      <form method="post" action="/staging/logout" className="sm:ml-auto">
        <Button type="submit">Sign out</Button>
      </form>
    </nav>
    <header className="rounded-2xl bg-slate-950 p-6 text-white sm:p-8">
      <h1 className="text-3xl font-semibold">{workspace?.title ?? "Merchandise workspace"}</h1>
      {workspace && <p className="mt-2 max-w-3xl text-slate-200">{workspace.description}</p>}
      {review.data && <p className="mt-4 text-sm text-slate-300">Signed in as {review.data.username}</p>}
    </header>
    <section className="py-8" aria-labelledby="merchandise-review">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="merchandise-review" className="text-xl font-semibold">{showHistory ? "Processed orders" : workspace?.queue ?? "Orders"}</h2>
      {hasQueue && <Button type="button" variant="outline" onClick={()=>setShowHistory(value=>!value)}>
        {showHistory ? "Back to queue" : "View processed orders"}
      </Button>}
    </div>
    {review.isLoading && <p className="my-4" role="status">Loading test orders…</p>}
    {review.error && <p className="my-4" role="alert">{review.error.message} <a href="/staging" className="underline">Open the review workspace</a></p>}
    {role === "employee" && <form onSubmit={createOrder} className="my-4 flex flex-wrap items-end gap-3">
      <label className="grid gap-1">Product
        <select name="productId" required className="rounded-md border p-2">
          <option value="">Choose a product</option>
          {products.filter(product=>product.sku==="STG-MERCH-SCHOOL-ARMCHAIR" && product.stockQuantity>0).map(product=>
            <option key={product.id} value={product.id}>{product.name} · US&#36;{product.price}</option>)}
        </select>
      </label>
      <label className="grid gap-1">Quantity
        <Input name="quantity" type="number" min="1" max="100" defaultValue="1" required />
      </label>
      <Button type="submit" disabled={mutation.isPending}>Place test order</Button>
    </form>}
    {message && <p role="status" className="my-3">{message}</p>}
    {workspace && orders.length === 0 && <p className="my-5 rounded-lg border bg-white p-5 text-sm">
      {showHistory ? "No processed orders yet." : workspace.empty}
    </p>}
    <ul className="mt-4 space-y-3">
      {orders.map(order => {
        const task = queueActions?.[order.status];
        return <li key={order.id} className="rounded-lg border bg-white p-4">
          <p className="font-medium">{order.product_name} × {order.quantity} · USD {order.total}</p>
          <p className="text-sm">Items USD {order.subtotal} · Test delivery USD {order.delivery_fee}</p>
          <p className="text-sm capitalize">{order.status.replaceAll("_"," ")}</p>
          <p className="text-sm font-mono">{order.id}</p>
          {order.receipt_reference && <p className="text-sm">Submitted test reference {order.receipt_reference}</p>}
          {task && <form onSubmit={event=>advance(event,order.id,task[0])} className="mt-3 flex flex-wrap items-end gap-3">
            {(task[0] === "receipt" || task[0] === "verify") && <label className="grid gap-1">Test receipt reference
              <Input name="reference" placeholder="STG-EXAMPLE" maxLength={44} required />
            </label>}
            {task[0] === "verify" && <label className="grid gap-1">Test receipt amount (USD)
              <Input name="amount" inputMode="decimal" pattern="[0-9]{1,8}\.[0-9]{2}" placeholder="37.50" required />
            </label>}
            <Button type="submit" disabled={mutation.isPending}>{task[1]}</Button>
          </form>}
        </li>;
      })}
    </ul>
    </section>
  </main>;
}
