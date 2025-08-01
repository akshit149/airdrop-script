import random
import csv


def generate_address():
    hex_chars = '0123456789abcdef'
    return '0x' + ''.join(random.choice(hex_chars) for _ in range(40))

addresses = set()
while len(addresses) < 28288:
    addresses.add(generate_address())


with open('addresses.csv', 'w', newline='') as csvfile:
    writer = csv.writer(csvfile)
    writer.writerow(['address', 'amount'])
    for addr in addresses:
        amount = round(random.uniform(0.01, 0.0005), 4)
        writer.writerow([addr, amount])
        



# # # # Initialize total amount variable
# total_amount = 0.0

# # Open the CSV file
# with open('addresses.csv', mode='r') as file:
#     csv_reader = csv.reader(file)
    
#     # Skip the header
#     next(csv_reader)
    
#     # Loop through each row
#     for row in csv_reader:
#         # Add the amount (convert to float) to the total
#         total_amount += float(row[1])

# # Print the total amount
# print(f"Total amount: {total_amount}")
