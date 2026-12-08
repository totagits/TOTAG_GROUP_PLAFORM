import React, { useState, useEffect, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, ArrowLeft, Calendar, Search } from "lucide-react";
import { Link } from "wouter";
import TGMLogo from "@assets/Logo for TGM_1753450516331.png";

function formatDeliveryDate(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "Pending";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Pending" : date.toISOString().slice(0, 10);
}

const trackingLabels: Record<string, string> = {
  pending: "Order placed",
  order_placed: "Order placed",
  confirmed: "Confirmed",
  processing: "Preparing order",
  shipped: "Dispatched",
  dispatched: "Dispatched",
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  failed: "Delivery could not be completed",
};

export default function OrderTrackingPage() {
  const [trackingNumber, setTrackingNumber] = useState("");
  const [orderData, setOrderData] = useState<{ orderNumber: string; status: string; estimatedDelivery: string } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const lookupVersion = useRef(0);

  // Check for tracking number from payment completion
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const orderNumber = urlParams.get('order') || sessionStorage.getItem('orderNumber');
    
    if (orderNumber) {
      setTrackingNumber(orderNumber);
      // Auto-search when component loads with order number
      void handleTrackOrder(orderNumber);
    }
  }, []);

  const handleTrackOrder = async (orderNum?: string) => {
    const searchNumber = (orderNum ?? trackingNumber).trim();
    const version = ++lookupVersion.current;
    setOrderData(null);

    if (!searchNumber) {
      setIsLoading(false);
      setError("Please enter an order number");
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(searchNumber)}`);
      if (version !== lookupVersion.current) return;
      if (response.status === 404) {
        setError("Order not found. Please check your order number.");
        return;
      }
      if (!response.ok) throw new Error("Tracking request failed");

      const result = await response.json();
      if (version !== lookupVersion.current) return;
      if (result.success !== true || typeof result.order?.orderNumber !== "string") {
        throw new Error("Invalid tracking response");
      }

      const deliveryStatus = result.delivery?.status;
      const orderStatus = result.order.status;
      const currentStatus = ["cancelled", "delivered"].includes(orderStatus)
        ? orderStatus
        : deliveryStatus && deliveryStatus !== "pending" ? deliveryStatus : orderStatus;
      setOrderData({
        orderNumber: result.order.orderNumber,
        status: Object.prototype.hasOwnProperty.call(trackingLabels, currentStatus)
          ? trackingLabels[currentStatus]
          : "Status update pending",
        estimatedDelivery: formatDeliveryDate(result.delivery?.estimatedArrival ?? result.order.estimatedDelivery),
      });
    } catch {
      if (version === lookupVersion.current) {
        setError("Order tracking is temporarily unavailable. Please try again later.");
      }
    } finally {
      if (version === lookupVersion.current) setIsLoading(false);
    }
  };


  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white shadow-sm border-b">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <Link href="/general-merchandise">
                <Button variant="outline" size="sm">
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  Back to Store
                </Button>
              </Link>
              <div className="flex items-center space-x-3">
                <img src={TGMLogo} alt="TGM Logo" className="h-24 w-24 rounded-full" />
                <div>
                  <h1 className="text-xl font-bold text-gray-900">Order Tracking</h1>
                  <p className="text-sm text-gray-500">Track your TGM delivery</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          
          {/* Tracking Search */}
          <Card className="mb-8">
            <CardHeader>
              <CardTitle className="flex items-center">
                <Search className="h-5 w-5 mr-2 text-purple-600" />
                Track Your Order
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex gap-4">
                <div className="flex-1">
                  <Label htmlFor="tracking">Order number</Label>
                  <Input
                    id="tracking"
                    placeholder="Enter your order number"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleTrackOrder()}
                  />
                </div>
                <div className="flex items-end">
                  <Button 
                    onClick={() => handleTrackOrder()} 
                    disabled={isLoading}
                    className="bg-purple-600 hover:bg-purple-700"
                  >
                    {isLoading ? (
                      <div className="h-4 w-4 animate-spin border-2 border-white border-t-transparent rounded-full" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    {isLoading ? "Tracking..." : "Track Order"}
                  </Button>
                </div>
              </div>
              {error && (
                <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg">
                  <div className="flex items-center text-red-700">
                    <AlertCircle className="h-4 w-4 mr-2" />
                    <span className="text-sm">{error}</span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {orderData && (
            <Card aria-live="polite">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle>Order #{orderData.orderNumber}</CardTitle>
                <Badge variant="secondary">{orderData.status}</Badge>
              </CardHeader>
              <CardContent className="flex items-center gap-2 text-sm text-gray-600">
                <Calendar className="h-4 w-4" aria-hidden="true" />
                <span>Estimated delivery</span>
                <strong className="text-gray-900">{orderData.estimatedDelivery}</strong>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}