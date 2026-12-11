param(
    [Parameter(Mandatory = $true)]
    [string]$WebAppUrl
)

$productId = "0d0df307-0553-4dfd-8597-e3c2fd5300eb"
$token = "54f10e32-bdf4-49cd-a464-33dc87c7c001"
$uri = "https://api.maytapi.com/api/$productId/setWebhook"

$headers = @{
    "x-maytapi-key" = $token
    "Content-Type"  = "application/json"
}

$body = @{
    webhook = $WebAppUrl
} | ConvertTo-Json

Write-Host "Registering MayTAPI webhook..."
$response = Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -Body $body
$response | ConvertTo-Json -Depth 5
