import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const endpoint = "/api/merchandise/review/orders";
const actions: Record<string, Record<string, [string, string]>> = {
  employee: { awaiting_receipt: ["receipt", "Submit test receipt"] },
  finance_reviewer: { awaiting_finance: ["verify", "Verify test receipt"] },
  merchandise_warehouse: { payment_verified: ["pack", "Mark packed"] },
  merchandise_delivery: { packed: ["dispatch", "Dispatch test order"], out_for_delivery: ["deliver", "Mark delivered"] },
};
type CatalogProduct = {id: number; sku: string; name: string; price: string; stockQuantity: number};
type Order = {id:string; product_name:string; quantity:number; subtotal:string; delivery_fee:string; total:string; status:string; receipt_reference:string|null};
type Review = {role:string; orders:Order[]};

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
  const isReadOnly = role === "staging_admin" || role === "auditor";

  return <section className="mx-auto max-w-5xl px-4 py-8" aria-labelledby="merchandise-review">
    <h2 id="merchandise-review" tabIndex={-1} className="scroll-mt-56 text-xl font-semibold">Test order workflow</h2>
    <p className="my-2 text-sm">Use synthetic receipts and orders. No money moves.</p>
    {review.isLoading && <p role="status">Loading test orders…</p>}
    {review.error && <p role="alert">{review.error.message} <a href="/staging" className="underline">Open the staging workspace</a></p>}
    {isReadOnly && <div className="my-4 space-y-3">
      <p className="text-sm">This account can view test orders. Use <strong>review_employee</strong> to place an order and submit a test receipt. Finance, warehouse, and delivery each sign in with their assigned review account.</p>
      <form method="post" action="/staging/logout">
        <Button type="submit">Switch review account</Button>
      </form>
    </div>}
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
    {review.data && review.data.orders.length === 0 && <p>No test orders yet.</p>}
    <ul className="space-y-3">
      {review.data?.orders.map(order => {
        const task = actions[review.data.role]?.[order.status];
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
  </section>;
}
